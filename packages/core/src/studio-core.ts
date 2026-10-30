import { readFileSync } from 'node:fs';
import { access, mkdir, readFile, readdir, stat } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import {
  FrameChecksSchema,
  FlowsSchema,
  FrameFactsSchema,
  FrameNodesSchema,
  ProjectSchema,
  WorkspaceSchema,
  type CanvasFrame,
  type CanvasResponse,
  type CheckCounts,
  type Comment,
  type CommentsResponse,
  type CompareImageQuery,
  type CompareQuery,
  type CompareResponse,
  type CreateCommentBody,
  type CreateProjectBody,
  type AddWaiverBody,
  type FrameChecks,
  type FrameChecksResponse,
  type FrameFacts,
  type FrameNodes,
  type PatchCommentBody,
  type PatchProjectBody,
  type Project,
  type ProjectChecksResponse,
  type ProjectSummary,
  type ProjectWideChecksResponse,
  type RenderErrorRecord,
  type ReviewsResponse,
  type Screen,
  type ScreenStatus,
  type ServerEvent,
  type SnapResponse,
  type SnapshotLevelName,
  type SnapshotReviewBody,
  type SnapshotReviewResponse,
  type StartReviewBody,
  type StartReviewResponse,
  type SubmitReviewBody,
  type SubmitReviewResponse,
  type ViewportVisible,
  type WaivedFinding,
  type WaivedFrameChecks,
  type Workspace,
  type WorkspaceSummary,
} from '@studio/contract';
import { runProjectWideChecks } from '@studio/checks';
import { PNG } from 'pngjs';
import { ChromiumPool, RenderError, type ChromiumPoolOptions, type FrameRenderer, type RenderOutput } from '@studio/renderer';
import { writeFileAtomic, writeJsonAtomic } from './atomic-write.js';
import { layoutCanvas } from './canvas-layout.js';
import { frameInputsKey, hashProjectInputs } from './check-inputs.js';
import { addCommentFileMessage, createCommentFile, setCommentFileStatus } from './comment-writer.js';
import { commentRel, computePins, humanActor, isCommentRel, type Actor } from './comment-rules.js';
import { GateBlockedStudioError, StudioError } from './errors.js';
import { isReviewSnapshotRel, schemaNameFor } from './file-kinds.js';
import { computeFrameVersion, frameIdForFile, listFrames, type FrameRecord } from './frames.js';
import { findWaiver, gateReview, rootNodeOf, type ChecksOutcome } from './gate.js';
import { projectDir, workspaceDir, workspacesDir } from './home.js';
import { JobScheduler } from './job-scheduler.js';
import { ProjectState } from './project-state.js';
import { createProject } from './project.js';
import { DIFF_FILL, comparePngs } from './reviews/compare.js';
import { reviewFrameRel, reviewSnapshotRel, roundOfDirName, roundOfRel, roundRel } from './reviews/paths.js';
import { snapshotReviewRound, startReviewRound, submitReviewFrame, type ReviewProject } from './reviews/rounds.js';
import { listReviews } from './reviews/summary.js';
import { addWaiverToScreen, readScreenFile, screenRel, updateScreenFile, writeScreenStatus } from './screen-files.js';
import { appendStatusLog } from './status-log.js';
import { DEVICES } from './templates/base-css.js';
import { startWatcher, type StudioWatcher, type WatchEvent } from './watcher.js';
import { createWorkspace } from './workspace.js';
import { fileQueue } from './write-queue.js';

type Theme = 'light' | 'dark';

export interface StudioCoreOptions {
  home: string;
  /** Mặc định là pool Playwright Chromium. Test đưa renderer giả vào đây. */
  renderer?: FrameRenderer;
  rendererOptions?: ChromiumPoolOptions;
  /** Gom các thay đổi file theo project trong khoảng này (docs/04 mục 5.1). */
  debounceMs?: number;
}

export type StudioEventListener = (event: ServerEvent) => void;

/** Vi phạm rút gọn giữ trong bộ nhớ để đếm lỗi Chặn chưa miễn trừ mà không đọc lại file. `node` đã thay bằng node gốc khi vi phạm không có node. */
interface BriefFinding {
  rule: string;
  severity: WaivedFinding['severity'];
  node: string;
}

/** `inputs` là khoá đầu vào của luật ngoài phiên bản frame (`check-inputs.ts`); kết quả chỉ còn hiệu lực khi cả hai khớp frame hiện tại. */
type RenderResult =
  | { version: string; inputs: string; status: 'ok'; counts: CheckCounts; findings: BriefFinding[] }
  | { version: string | null; inputs: string | null; status: 'error'; error: RenderErrorRecord };

interface FrameRuntime {
  version: string | null;
  inputs: string | null;
  results: Map<Theme, RenderResult>;
}

interface ProjectRuntime {
  state: ProjectState;
  announced: boolean;
  errorSignature: string;
  /** Băm đầu vào dùng chung cả project lần tính gần nhất. */
  inputs: string;
  frames: Map<string, FrameRuntime>;
  /** Kết quả kiểm xuyên màn gần nhất, cho trang tổng quan vòng đọc mà không chạy lại. */
  projectWide?: ProjectWideChecksResponse;
}

interface Pending {
  rels: Set<string>;
  rescan: boolean;
}

interface RenderJob {
  key: string;
  ref: string;
  frameId: string;
  version: string;
  inputs: string;
  theme: Theme;
  /** Vẽ lại dù đã có kết quả cho phiên bản này (sửa `system/` hay `tokens/`). */
  force: boolean;
  /** Việc nền lúc khởi động, không phải frame vừa bị sửa. */
  warmup: boolean;
  /** Báo sự kiện kể cả khi lấy từ kết quả đã lưu. */
  announce: boolean;
  /** Việc chụp cho CLI: luôn vẽ lại kèm PNG 1x, và đưa kết quả vẽ cho bên chờ. */
  capture?: (output: RenderOutput) => void;
}

interface Viewport {
  project: string | undefined;
  frames: Set<string>;
}

const BUSY_NOTIFY_MS = 200;
const DEFAULT_DEBOUNCE_MS = 120;
const MAX_CHECK_ATTEMPTS = 5;
const SNAPSHOT_LEVEL: SnapshotLevelName = '2x';
const SNAPSHOT_LEVELS: SnapshotLevelName[] = ['2x', '1x', '0.25x'];

/** 2x là PNG, hai mức nhỏ là WebP (docs/04 mục 5.2). */
export const snapshotPath = (dir: string, frame: string, version: string, theme: string, level: string) =>
  join(dir, '.studio', 'snapshots', frame, version, `${theme}@${level}.${level === SNAPSHOT_LEVEL ? 'png' : 'webp'}`);
export const nodesPath = (dir: string, frame: string, version: string, theme: string) => join(dir, '.studio', 'nodes', frame, version, `${theme}.json`);
export const checksPath = (dir: string, frame: string, version: string, theme: string) => join(dir, '.studio', 'checks', frame, version, `${theme}.json`);
/** Số đo cho luật xuyên màn; chỉ có ở theme đầu của project. */
export const factsPath = (dir: string, frame: string, version: string, theme: string) => join(dir, '.studio', 'facts', frame, version, `${theme}.json`);
/** Ảnh diff của kiểu so sánh Khác biệt: theo cặp phiên bản, theme app và theme Studio (màu tô). */
export const compareDiffPath = (dir: string, frame: string, a: string, b: string, theme: string, scheme: string) =>
  join(dir, '.studio', 'compare', frame, `${a}-${b}`, `${theme}@${scheme}.png`);

const errorRecord = (error: unknown, fallbackFile: string): RenderErrorRecord =>
  error instanceof RenderError
    ? { code: error.code, file: error.file, message: error.message }
    : { code: 'RENDER_FAILED', file: fallbackFile, message: (error as Error).message };

/** Luồng prototype của project; file thiếu, hỏng hoặc sai schema thì không có luồng nào (Studio vẫn chạy bình thường). */
const readFlows = (dir: string) => {
  try {
    const parsed = FlowsSchema.safeParse(JSON.parse(readFileSync(join(dir, 'flows', 'flows.json'), 'utf8')));
    return parsed.success ? parsed.data.flows : [];
  } catch {
    return [];
  }
};

/**
 * Lõi thuần TS của Studio, tạo ngoài Nest: index trong bộ nhớ, watcher chokidar, hàng đợi renderer và
 * các thao tác dữ liệu workspace/project mà REST và WS gọi vào.
 */
export class StudioCore {
  readonly home: string;
  readonly #renderer: FrameRenderer;
  readonly #debounceMs: number;
  readonly #workspaces = new Map<string, Workspace>();
  readonly #projects = new Map<string, ProjectRuntime>();
  readonly #pending = new Map<string, Pending>();
  readonly #timers = new Map<string, NodeJS.Timeout>();
  readonly #chains = new Map<string, Promise<void>>();
  readonly #waiters = new Map<string, Set<() => void>>();
  readonly #inflight = new Set<Promise<unknown>>();
  readonly #listeners = new Set<StudioEventListener>();
  readonly #viewports = new Map<object, Viewport>();
  readonly #viewedTheme = new Map<string, Theme>();
  readonly #scheduler: JobScheduler<RenderJob>;
  #watcher: StudioWatcher | undefined;
  #initializing = false;
  #stopped = false;
  #busyTimer: NodeJS.Timeout | undefined;
  #lastBusy = 0;
  #captureSeq = 0;

  constructor(options: StudioCoreOptions) {
    this.home = options.home;
    this.#renderer = options.renderer ?? new ChromiumPool(options.rendererOptions);
    this.#debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
    this.#scheduler = new JobScheduler<RenderJob>({
      concurrency: this.#renderer.concurrency,
      priorityOf: (job) => this.#priorityOf(job),
      run: (job) => this.#runJob(job),
      merge: (queued, incoming) => ({ ...incoming, force: queued.force || incoming.force, warmup: queued.warmup && incoming.warmup, announce: queued.announce || incoming.announce }),
      onChange: () => this.#notifyBusy(),
    });
  }

  get workspacesRoot(): string {
    return workspacesDir(this.home);
  }

  async start(): Promise<void> {
    await mkdir(this.workspacesRoot, { recursive: true });
    // Chromium chưa cài thì vẫn phục vụ dữ liệu; mỗi frame sẽ báo lỗi render của riêng nó.
    await this.#renderer.start().catch(() => undefined);

    this.#initializing = true;
    this.#watcher = await startWatcher(this.workspacesRoot, (event, path) => this.#onFileEvent(event, path));
    await Promise.all([...this.#inflight]);
    await Promise.all([...this.#pending.keys()].map((key) => this.#serialize(key, () => this.#flush(key, true))));
    this.#initializing = false;
    for (const key of this.#pending.keys()) this.#schedule(key);
  }

  /** Dừng watcher, bỏ việc đang chờ, đợi việc đang chạy, rồi đóng renderer (và Chromium). */
  async stop(): Promise<void> {
    if (this.#stopped) return;
    this.#stopped = true;
    for (const timer of this.#timers.values()) clearTimeout(timer);
    this.#timers.clear();
    clearTimeout(this.#busyTimer);
    await this.#watcher?.close();
    await Promise.all([...this.#inflight, ...this.#chains.values()]);
    await fileQueue.idle();
    await this.#scheduler.stop();
    for (const key of [...this.#waiters.keys()]) this.#settle(key);
    await this.#renderer.close();
    this.#listeners.clear();
    this.#viewports.clear();
  }

  on(listener: StudioEventListener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Chờ hàng đợi renderer rỗng. Dùng trong test và khi tắt. */
  idle(): Promise<void> {
    return this.#scheduler.idle();
  }

  // ---- E1, E3: workspace và project -------------------------------------------------------------------

  listWorkspaces(): WorkspaceSummary[] {
    return [...this.#workspaces.values()]
      .sort((a, b) => a.slug.localeCompare(b.slug))
      .map((workspace) => ({ ...workspace, projectCount: this.#listedOf(workspace.slug).length }));
  }

  async createWorkspace(input: { name: string; slug?: string }): Promise<Workspace> {
    const workspace = await createWorkspace({ home: this.home, ...input });
    this.#workspaces.set(workspace.slug, workspace);
    return workspace;
  }

  listProjects(workspace: string): ProjectSummary[] {
    this.#requireWorkspace(workspace);
    return this.#listedOf(workspace).map((runtime) => this.#summary(runtime));
  }

  async createProject(workspace: string, input: Omit<CreateProjectBody, 'slug'> & { slug?: string }): Promise<Project> {
    this.#requireWorkspace(workspace);
    const project = await createProject({ home: this.home, workspace, ...input });
    // Đưa vào index ngay để REST thấy liền; watcher tới sau không còn gì để đổi.
    const key = `${workspace}/${project.slug}`;
    await this.#serialize(key, async () => {
      this.#pendingFor(key).rescan = true;
      await this.#flush(key, false);
    });
    return project;
  }

  /** Đổi tên, ảnh bìa, lưu trữ. Chỉ ghi `project.json`, không đụng file nào khác. */
  async patchProject(workspace: string, slug: string, patch: PatchProjectBody): Promise<Project> {
    const runtime = this.#requireProject(workspace, slug);
    const current = runtime.state.project as Project;
    if (patch.coverFrame && !listFrames(runtime.state).some((frame) => frame.id === patch.coverFrame)) {
      throw new StudioError('FRAME_NOT_FOUND', `Frame "${patch.coverFrame}" không có trong project`);
    }
    const { coverFrame: previousCover, ...rest } = current;
    void previousCover;
    const cover = patch.coverFrame === undefined ? current.coverFrame : (patch.coverFrame ?? undefined);
    const next = ProjectSchema.parse({
      ...rest,
      ...(patch.name !== undefined && { name: patch.name }),
      ...(patch.status !== undefined && { status: patch.status }),
      ...(cover !== undefined && { coverFrame: cover }),
      updatedAt: new Date().toISOString(),
    });
    await writeJsonAtomic(join(runtime.state.dir, 'project.json'), next);
    const key = `${workspace}/${slug}`;
    await this.#serialize(key, async () => {
      this.#pendingFor(key).rels.add('project.json');
      await this.#flush(key, false);
    });
    return next;
  }

  // ---- E5: canvas, kiểm, ảnh chụp ---------------------------------------------------------------------

  getCanvas(workspace: string, slug: string, requestedTheme?: Theme): CanvasResponse {
    const runtime = this.#requireProject(workspace, slug);
    const project = runtime.state.project as Project;
    const theme = this.#validTheme(runtime, requestedTheme);
    const frames = listFrames(runtime.state);
    const byId = new Map(frames.map((frame) => [frame.id, frame]));
    const statusOf = new Map(runtime.state.screens().map((screen) => [screen.code, screen.status]));
    const pages = layoutCanvas(project, frames).map((page) => ({
      id: page.id,
      name: page.name,
      sections: page.sections,
      frames: page.placements.map((placement): CanvasFrame => {
        const frame = byId.get(placement.id) as FrameRecord;
        const result = runtime.frames.get(frame.id)?.results.get(theme);
        return {
          id: frame.id,
          kind: frame.kind,
          name: frame.name,
          file: frame.file,
          ...(frame.section && { section: frame.section }),
          device: frame.device,
          version: runtime.frames.get(frame.id)?.version ?? null,
          x: placement.x,
          y: placement.y,
          width: placement.width,
          height: placement.height,
          ...(frame.screen && statusOf.has(frame.screen) && { status: statusOf.get(frame.screen) }),
          error: result?.status === 'error' ? result.error : null,
        };
      }),
    }));
    return { project: runtime.state.ref, name: project.name, theme, themes: [...project.themes], pages, flows: readFlows(runtime.state.dir), errors: runtime.state.errors() };
  }

  /** Kết quả kiểm của phiên bản hiện tại ở một theme. `waived` và `counts` tính lúc đọc từ miễn trừ hiện có trong `screen.json`. */
  async getFrameChecks(workspace: string, slug: string, frameId: string, theme?: Theme): Promise<FrameChecksResponse> {
    const runtime = this.#requireProject(workspace, slug);
    const chosen = this.#validTheme(runtime, theme);
    if (!runtime.frames.has(frameId)) throw new StudioError('FRAME_NOT_FOUND', `Không có frame "${frameId}" trong project`);
    const outcome = await this.#readChecks(runtime, frameId, chosen);
    const frame = runtime.frames.get(frameId) as FrameRuntime;
    if (outcome.status === 'pending') return { frame: frameId, version: frame.version, theme: chosen, status: 'pending' };
    if (outcome.status === 'error') return { frame: frameId, version: outcome.version, theme: chosen, status: 'error', error: outcome.error };
    return { frame: frameId, version: outcome.checks.version, theme: chosen, status: 'ready', checks: this.#withWaivers(runtime, frameId, outcome.checks) };
  }

  /** Kiểm của mọi frame ở mọi theme: trạng thái từng theme và số lỗi chưa miễn trừ (theo theme và gộp). */
  async getProjectChecks(workspace: string, slug: string): Promise<ProjectChecksResponse> {
    const runtime = this.#requireProject(workspace, slug);
    const themes = [...(runtime.state.project as Project).themes];
    const frames: ProjectChecksResponse['frames'] = {};
    for (const frame of listFrames(runtime.state)) {
      const total: CheckCounts = { block: 0, should: 0, hint: 0 };
      const byTheme: ProjectChecksResponse['frames'][string]['themes'] = {};
      for (const theme of themes) {
        const response = await this.getFrameChecks(workspace, slug, frame.id, theme);
        const counts = response.checks?.counts ?? { block: 0, should: 0, hint: 0 };
        for (const level of Object.keys(total) as (keyof CheckCounts)[]) total[level] += counts[level];
        byTheme[theme] = {
          version: response.version,
          status: response.status,
          counts,
          ...(response.checks && { ranAt: response.checks.ranAt, findings: response.checks.findings }),
          ...(response.error && { error: response.error }),
        };
      }
      frames[frame.id] = { version: runtime.frames.get(frame.id)?.version ?? null, themes: byTheme, counts: total };
    }
    return { project: runtime.state.ref, themes, frames };
  }

  /** Kết quả đã lưu của phiên bản hiện tại, hoặc `pending` khi chưa có, đã cũ hay không đọc được. */
  async #readChecks(runtime: ProjectRuntime, frameId: string, theme: Theme): Promise<{ status: 'pending' } | { status: 'error'; version: string | null; error: RenderErrorRecord } | { status: 'ready'; checks: FrameChecks }> {
    const frame = runtime.frames.get(frameId);
    const result = frame?.results.get(theme);
    if (!frame || !result || result.version !== frame.version || result.inputs !== frame.inputs) return { status: 'pending' };
    if (result.status === 'error') return { status: 'error', version: result.version, error: result.error };
    try {
      const parsed = FrameChecksSchema.safeParse(JSON.parse(await readFile(checksPath(runtime.state.dir, frameId, result.version, theme), 'utf8')));
      return parsed.success && parsed.data.inputs === frame.inputs ? { status: 'ready', checks: parsed.data } : { status: 'pending' };
    } catch {
      return { status: 'pending' };
    }
  }

  #waiversOf(runtime: ProjectRuntime, frameId: string): Screen['waivers'] {
    const code = frameId.startsWith('DS-') ? undefined : frameId.split('@')[0];
    return (code && runtime.state.file<Screen>(screenRel(code))?.waivers) || [];
  }

  /** Gắn `waived` vào từng vi phạm và đếm lại không tính vi phạm đã miễn trừ. */
  #withWaivers(runtime: ProjectRuntime, frameId: string, checks: FrameChecks): WaivedFrameChecks {
    const waivers = this.#waiversOf(runtime, frameId);
    const counts: CheckCounts = { block: 0, should: 0, hint: 0 };
    const findings = checks.findings.map((finding): WaivedFinding => {
      const waiver = findWaiver(waivers, frameId, finding);
      if (!waiver) counts[finding.severity] += 1;
      return { ...finding, waived: waiver !== undefined, ...(waiver && { waiver }) };
    });
    return { ...checks, findings, counts };
  }

  /** Đường dẫn file ảnh chụp của (frame, phiên bản, theme). */
  async getSnapshotFile(workspace: string, slug: string, frameId: string, version: string, level: string, theme?: Theme): Promise<string> {
    const runtime = this.#requireProject(workspace, slug);
    const chosen = this.#validTheme(runtime, theme);
    const file = snapshotPath(runtime.state.dir, frameId, version, chosen, level);
    const exists = SNAPSHOT_LEVELS.includes(level as SnapshotLevelName) && (await access(file).then(() => true, () => false));
    if (!exists) throw new StudioError('SNAPSHOT_NOT_FOUND', `Chưa có ảnh ${level} của ${frameId} ở phiên bản ${version}, theme ${chosen}`);
    return file;
  }

  /** Mã frame ứng với một file HTML trong project (cho frame origin chèn `data-frame`). */
  frameIdForFile(workspace: string, slug: string, rel: string): string | undefined {
    const runtime = this.#projects.get(`${workspace}/${slug}`);
    return runtime && frameIdForFile(listFrames(runtime.state), rel);
  }

  projectDir(workspace: string, slug: string): string {
    return projectDir(this.home, workspace, slug);
  }

  // ---- E7: comment ------------------------------------------------------------------------------------

  /** Comment của project kèm vị trí ghim, giải neo trên bản đồ node của phiên bản hiện tại ở `theme` (AC20). */
  async listComments(workspace: string, slug: string, theme?: Theme): Promise<CommentsResponse> {
    const runtime = this.#requireProject(workspace, slug);
    const chosen = this.#validTheme(runtime, theme);
    const comments = runtime.state.comments().sort((a, b) => a.id.localeCompare(b.id));
    const maps = new Map<string, FrameNodes | undefined>();
    for (const frame of new Set(comments.map((comment) => comment.frame))) {
      const version = runtime.frames.get(frame)?.version;
      maps.set(frame, version ? await this.#readNodes(runtime.state.dir, frame, version, chosen) : undefined);
    }
    return { comments, pins: computePins(comments, (frame) => maps.get(frame)) };
  }

  async createComment(workspace: string, slug: string, body: CreateCommentBody, actor: Actor = humanActor()): Promise<Comment> {
    const runtime = this.#requireProject(workspace, slug);
    const frameVersion = this.#frameVersion(runtime, body.frame);
    const comment = await createCommentFile(runtime.state.dir, { ...body, project: runtime.state.ref, frameVersion, actor });
    return this.#syncWrittenComment(runtime, comment);
  }

  async addCommentMessage(workspace: string, slug: string, id: string, body: string, actor: Actor = humanActor()): Promise<Comment> {
    const runtime = this.#requireProject(workspace, slug);
    const comment = await addCommentFileMessage(runtime.state.dir, id, body, actor, () => runtime.state.file<Comment>(commentRel(id)));
    return this.#syncWrittenComment(runtime, comment);
  }

  /** Đổi trạng thái thread theo luật AC27 (`applyStatusChange`). */
  async setCommentStatus(workspace: string, slug: string, id: string, change: PatchCommentBody, actor: Actor = humanActor()): Promise<Comment> {
    const runtime = this.#requireProject(workspace, slug);
    const comment = await setCommentFileStatus(
      runtime.state.dir,
      id,
      change,
      (current) => runtime.frames.get(current.frame)?.version ?? current.frameVersion,
      actor,
      () => runtime.state.file<Comment>(commentRel(id)),
    );
    return this.#syncWrittenComment(runtime, comment);
  }

  #frameVersion(runtime: ProjectRuntime, frame: string): string {
    const version = listFrames(runtime.state).some((candidate) => candidate.id === frame) ? runtime.frames.get(frame)?.version : undefined;
    if (!version) throw new StudioError('FRAME_NOT_FOUND', `Không có frame "${frame}" trong project`);
    return version;
  }

  /**
   * Đối chiếu comment vừa ghi vào index. Sự kiện chỉ do bước đối chiếu này phát (`#syncComment`), nên lần ghi này và lần
   * watcher bắt lại chính nó chỉ cho một sự kiện.
   */
  async #syncWrittenComment(runtime: ProjectRuntime, comment: Comment): Promise<Comment> {
    await this.#serialize(runtime.state.ref, () => this.#syncComment(runtime, commentRel(comment.id), false));
    return comment;
  }

  /** Đọc lại một file comment vào index và phát đúng một sự kiện nếu nội dung hợp lệ đổi. Gọi trong hàng đợi của project. */
  async #syncComment(runtime: ProjectRuntime, rel: string, quiet: boolean): Promise<void> {
    const before = runtime.state.file<Comment>(rel);
    await runtime.state.refresh(rel);
    const after = runtime.state.file<Comment>(rel);
    if (quiet || !after || JSON.stringify(after) === JSON.stringify(before)) return;
    this.#emit({ event: before ? 'comment.updated' : 'comment.created', data: { project: runtime.state.ref, id: after.id } });
  }

  async #readNodes(dir: string, frame: string, version: string, theme: Theme): Promise<FrameNodes | undefined> {
    try {
      const parsed = FrameNodesSchema.safeParse(JSON.parse(await readFile(nodesPath(dir, frame, version, theme), 'utf8')));
      return parsed.success && parsed.data.frame === frame && parsed.data.version === version && parsed.data.theme === theme ? parsed.data : undefined;
    } catch {
      return undefined;
    }
  }

  // ---- E8: trạng thái màn, cổng chặn, miễn trừ ---------------------------------------------------------

  /**
   * Đổi trạng thái của màn chứa `frame` (mã frame bất kỳ của màn; `S07` hay `S07@het-gio` cùng một màn).
   * Sang `in-review` phải qua `gateReview` (AC18); `approved` chỉ do human. Ghi nguyên tử rồi phát `project.updated`.
   */
  async setScreenStatus(workspace: string, slug: string, frame: string, status: ScreenStatus, actor: Actor = humanActor()): Promise<Screen> {
    const runtime = this.#requireProject(workspace, slug);
    const code = this.#screenOf(runtime, frame);
    const rel = screenRel(code);
    const fallback = () => runtime.state.file<Screen>(rel);
    if (status === 'approved' && actor.kind !== 'human') throw new StudioError('STATUS_FORBIDDEN', 'Chỉ human được đặt trạng thái approved');
    const current = (await readScreenFile(runtime.state.dir, code)) ?? fallback();
    if (!current) throw new StudioError('SCREEN_NOT_FOUND', `Không có màn "${code}" trong project`);
    if (current.status === status) return current;

    if (status === 'in-review') await this.#passGate(runtime, code);
    const { screen } = await writeScreenStatus(runtime.state.dir, code, status, actor, { fallback });
    await this.#serialize(runtime.state.ref, () => this.#syncScreen(runtime, rel));
    return screen;
  }

  /** Thêm miễn trừ cho (luật, frame, node) vào `screen.json` của màn chứa `frame`. Không render lại. `reason` rỗng thì `REASON_REQUIRED`. */
  async addWaiver(workspace: string, slug: string, frame: string, input: AddWaiverBody, actor: Actor = humanActor()): Promise<Screen['waivers'][number]> {
    const runtime = this.#requireProject(workspace, slug);
    const code = this.#screenOf(runtime, frame);
    const rel = screenRel(code);
    const { waiver } = await addWaiverToScreen(runtime.state.dir, code, { ...input, frame }, actor, { fallback: () => runtime.state.file<Screen>(rel) });
    await this.#serialize(runtime.state.ref, () => this.#syncScreen(runtime, rel));
    return waiver;
  }

  #screenOf(runtime: ProjectRuntime, frame: string): string {
    const record = listFrames(runtime.state).find((candidate) => candidate.id === frame);
    if (!record) throw new StudioError('FRAME_NOT_FOUND', `Không có frame "${frame}" trong project`);
    if (!record.screen) throw new StudioError('SCREEN_NOT_FOUND', `Frame "${frame}" không thuộc màn nào`);
    return record.screen;
  }

  /** Đọc lại `screen.json` vào index và phát `project.updated` nếu nội dung hợp lệ đổi. Gọi trong hàng đợi của project. */
  async #syncScreen(runtime: ProjectRuntime, rel: string): Promise<void> {
    if (await runtime.state.refresh(rel)) this.#emit({ event: 'project.updated', data: { project: runtime.state.ref } });
  }

  /** Cổng chặn của màn: kiểm trước các frame chưa có kết quả ở phiên bản hiện tại, rồi ném `GATE_BLOCKED` nếu còn lỗi Chặn chưa miễn trừ. */
  async #passGate(runtime: ProjectRuntime, code: string): Promise<void> {
    await this.#refreshNow(runtime, screenRel(code));

    const project = runtime.state.project as Project;
    const screen = (await readScreenFile(runtime.state.dir, code)) ?? runtime.state.file<Screen>(screenRel(code));
    const frames = listFrames(runtime.state).filter((frame) => frame.screen === code).map((frame) => frame.id);
    const result = await gateReview({
      frames,
      themes: project.themes,
      waivers: screen?.waivers ?? [],
      load: (frame, theme) => this.#ensureChecks(runtime, frame, theme),
    });
    if (!result.ok) throw new GateBlockedStudioError(result.blocking);
  }

  /** Dựng lại phiên bản của frame chứa `rel` ngay bây giờ, không chờ watcher (debounce) thấy file đổi. */
  async #refreshNow(runtime: ProjectRuntime, rel: string): Promise<void> {
    const key = runtime.state.ref;
    this.#pendingFor(key).rels.add(rel);
    await this.#serialize(key, () => this.#flush(key, false));
  }

  /** Chạy bộ kiểm cho CLI: mỗi theme được hỏi (mặc định mọi theme của project) một kết quả ở phiên bản hiện tại, dùng lại kết quả đã lưu khi còn hiệu lực. */
  async runFrameChecks(workspace: string, slug: string, frameId: string, theme?: Theme): Promise<FrameChecksResponse[]> {
    const runtime = this.#requireProject(workspace, slug);
    const themes = theme ? [this.#validTheme(runtime, theme)] : [...(runtime.state.project as Project).themes];
    const frame = this.#requireFrame(runtime, frameId);
    await this.#refreshNow(runtime, frame.file);
    await Promise.all(themes.map((chosen) => this.#ensureChecks(runtime, frameId, chosen)));
    return Promise.all(themes.map((chosen) => this.getFrameChecks(workspace, slug, frameId, chosen)));
  }

  /** Chụp một frame ở một theme cho CLI bằng renderer của server (cùng hàng đợi, không mở Chromium thứ hai). Luôn vẽ lại. */
  async snapFrame(workspace: string, slug: string, frameId: string, theme?: Theme): Promise<SnapResponse> {
    const runtime = this.#requireProject(workspace, slug);
    const chosen = this.#validTheme(runtime, theme);
    const frame = this.#requireFrame(runtime, frameId);
    await this.#refreshNow(runtime, frame.file);
    for (let attempt = 0; attempt < MAX_CHECK_ATTEMPTS; attempt += 1) {
      if (this.#stopped) throw new Error('Core đã dừng');
      const known = runtime.frames.get(frameId);
      if (!known || known.version === null || known.inputs === null) {
        return { frame: frameId, version: null, theme: chosen, status: 'error', error: { code: 'FILE_MISSING', file: frame.file, message: `Không tìm thấy file ${frame.file}` } };
      }
      let output: RenderOutput | undefined;
      const { version, inputs } = known;
      this.#captureSeq += 1;
      const ref = runtime.state.ref;
      await this.#enqueueAndWait({
        key: `${ref}|${frameId}|${chosen}|snap${this.#captureSeq}`,
        ref,
        frameId,
        version,
        inputs,
        theme: chosen,
        force: true,
        warmup: false,
        announce: true,
        capture: (rendered) => {
          output = rendered;
        },
      });
      if (known.version !== version || known.inputs !== inputs) continue;
      if (output?.png1x) {
        return { frame: frameId, version, theme: chosen, status: 'ready', png: { '1x': Buffer.from(output.png1x).toString('base64'), '2x': Buffer.from(output.images['2x']).toString('base64') } };
      }
      const result = known.results.get(chosen);
      if (result?.status === 'error') return { frame: frameId, version, theme: chosen, status: 'error', error: result.error };
    }
    return { frame: frameId, version: null, theme: chosen, status: 'error', error: { code: 'RENDER_FAILED', file: frame.file, message: 'Frame liên tục đổi trong lúc chụp' } };
  }

  /**
   * Kiểm xuyên màn (docs/05 mục 1.8) trên số đo ở theme đầu của mọi frame màn hình. Frame chưa có số đo của phiên bản
   * hiện tại thì xếp việc vẽ vào hàng đợi renderer và chờ. Kết quả được giữ lại cho `getProjectWideChecks`.
   */
  async runProjectWideChecks(workspace: string, slug: string): Promise<ProjectWideChecksResponse> {
    const runtime = this.#requireProject(workspace, slug);
    const theme = this.#validTheme(runtime, undefined);
    const frames = listFrames(runtime.state).filter((frame) => frame.kind !== 'system');
    const outcomes = await Promise.all(frames.map(async (frame) => ({ frame: frame.id, outcome: await this.#ensureFacts(runtime, frame.id, theme) })));
    const facts: FrameFacts[] = [];
    const errors: NonNullable<ProjectWideChecksResponse['errors']> = [];
    for (const { frame, outcome } of outcomes) {
      if ('error' in outcome) errors.push({ frame, ...outcome.error });
      else facts.push(outcome.facts);
    }
    const result = await runProjectWideChecks({ projectDir: runtime.state.dir, frames: frames.map((frame) => frame.id), facts });
    const response: ProjectWideChecksResponse = { project: runtime.state.ref, theme, ranAt: new Date().toISOString(), ...result, ...(errors.length > 0 && { errors }) };
    runtime.projectWide = response;
    return response;
  }

  /** Kết quả kiểm xuyên màn gần nhất của project; chưa chạy lần nào thì `null`. */
  getProjectWideChecks(workspace: string, slug: string): ProjectWideChecksResponse | null {
    return this.#requireProject(workspace, slug).projectWide ?? null;
  }

  /** Số đo của phiên bản hiện tại; kết quả kiểm đã có mà thiếu file số đo (cache cũ) thì vẽ lại hẳn. */
  async #ensureFacts(runtime: ProjectRuntime, frameId: string, theme: Theme): Promise<{ facts: FrameFacts } | { error: RenderErrorRecord }> {
    const ref = runtime.state.ref;
    for (let attempt = 0; attempt < MAX_CHECK_ATTEMPTS; attempt += 1) {
      const outcome = await this.#ensureChecks(runtime, frameId, theme);
      if (outcome.status === 'error') return { error: outcome.error };
      const { version } = outcome.checks;
      try {
        const parsed = FrameFactsSchema.safeParse(JSON.parse(await readFile(factsPath(runtime.state.dir, frameId, version, theme), 'utf8')));
        if (parsed.success && parsed.data.version === version) return { facts: parsed.data };
      } catch {
        // Chưa có file số đo: vẽ lại bên dưới.
      }
      const known = runtime.frames.get(frameId);
      if (!known || known.version !== version || known.inputs === null) continue;
      await this.#enqueueAndWait({ key: `${ref}|${frameId}|${theme}`, ref, frameId, version, inputs: known.inputs, theme, force: true, warmup: false, announce: true });
    }
    const file = this.#requireFrame(runtime, frameId).file;
    return { error: { code: 'RENDER_FAILED', file, message: 'Renderer không trả số đo xuyên màn cho phiên bản hiện tại' } };
  }

  #requireFrame(runtime: ProjectRuntime, frameId: string): FrameRecord {
    const frame = listFrames(runtime.state).find((candidate) => candidate.id === frameId);
    if (!frame) throw new StudioError('FRAME_NOT_FOUND', `Không có frame "${frameId}" trong project`);
    return frame;
  }

  /** Kết quả kiểm của phiên bản hiện tại; chưa có thì xếp việc kiểm vào hàng đợi renderer và chờ xong. */
  async #ensureChecks(runtime: ProjectRuntime, frameId: string, theme: Theme): Promise<ChecksOutcome> {
    const ref = runtime.state.ref;
    let force = false;
    let file = '';
    for (let attempt = 0; attempt < MAX_CHECK_ATTEMPTS; attempt += 1) {
      if (this.#stopped) throw new Error('Core đã dừng');
      const known = runtime.frames.get(frameId);
      const frame = listFrames(runtime.state).find((candidate) => candidate.id === frameId);
      if (!known || !frame) throw new StudioError('FRAME_NOT_FOUND', `Không có frame "${frameId}" trong project`);
      file = frame.file;
      if (known.version === null || known.inputs === null) {
        return { status: 'error', error: { code: 'FILE_MISSING', file: frame.file, message: `Không tìm thấy file ${frame.file}` } };
      }
      const outcome = await this.#readChecks(runtime, frameId, theme);
      if (outcome.status === 'ready') return outcome;
      if (outcome.status === 'error') return outcome;
      // Đã có kết quả hợp lệ trong index mà file không đọc được: lần sau vẽ lại hẳn.
      force = force || known.results.get(theme)?.version === known.version;

      await this.#enqueueAndWait({ key: `${ref}|${frameId}|${theme}`, ref, frameId, version: known.version, inputs: known.inputs, theme, force, warmup: false, announce: true });
    }
    return { status: 'error', error: { code: 'RENDER_FAILED', file, message: 'Frame liên tục đổi trong lúc kiểm, chưa có kết quả cho phiên bản hiện tại' } };
  }

  async #enqueueAndWait(job: RenderJob): Promise<void> {
    const done = new Promise<void>((resolve) => {
      const waiting = this.#waiters.get(job.key) ?? new Set();
      waiting.add(resolve);
      this.#waiters.set(job.key, waiting);
    });
    this.#scheduler.enqueue(job);
    await done;
  }

  #settle(key: string): void {
    for (const resolve of this.#waiters.get(key) ?? []) resolve();
    this.#waiters.delete(key);
  }

  // ---- E13: vòng review ------------------------------------------------------------------------------

  /** Mọi vòng review, verdict tính lại lúc đọc. */
  listReviews(workspace: string, slug: string): Promise<ReviewsResponse> {
    return listReviews(this.#requireProject(workspace, slug).state);
  }

  async startReview(workspace: string, slug: string, body: StartReviewBody): Promise<StartReviewResponse> {
    const runtime = this.#requireProject(workspace, slug);
    const result = await startReviewRound(this.#reviewProject(runtime), body);
    await this.#syncReviews(runtime, [roundRel(result.round.round), ...result.closed.map(roundRel)]);
    return result;
  }

  async submitReview(workspace: string, slug: string, body: SubmitReviewBody): Promise<SubmitReviewResponse> {
    const runtime = this.#requireProject(workspace, slug);
    const result = await submitReviewFrame(this.#reviewProject(runtime), body);
    await this.#syncReviews(runtime, [reviewFrameRel(result.round, result.frame)]);
    return result;
  }

  /** Chép ảnh 2x vào vòng; frame chưa có ảnh trong `.studio/` thì chụp bằng renderer của server (cùng hàng đợi). */
  async snapshotReview(workspace: string, slug: string, body: SnapshotReviewBody): Promise<SnapshotReviewResponse> {
    const runtime = this.#requireProject(workspace, slug);
    const result = await snapshotReviewRound(this.#reviewProject(runtime), body, async (frame, theme) => {
      const snap = await this.snapFrame(workspace, slug, frame.id, theme);
      if (snap.status === 'ready' && snap.png && snap.version) return { version: snap.version, png: Buffer.from(snap.png['2x'], 'base64') };
      return { error: snap.error ?? { code: 'RENDER_FAILED', file: frame.file, message: 'Không chụp được frame' } };
    });
    if (result.images.length > 0) await this.#syncReviews(runtime, [], [result.round]);
    return result;
  }

  /** So hai phiên bản của frame bằng pixelmatch (E13-S3); ảnh diff ghi vào `.studio/compare/` cho route ảnh đọc lại. */
  async compare(workspace: string, slug: string, query: CompareQuery): Promise<Omit<CompareResponse, 'diffUrl'>> {
    const runtime = this.#requireProject(workspace, slug);
    const theme = this.#validTheme(runtime, query.theme);
    const { dir } = runtime.state;
    const scheme = query.scheme ?? 'light';
    const [a, b] = await Promise.all([this.#compareSnapshot(dir, query.frame, query.a, theme), this.#compareSnapshot(dir, query.frame, query.b, theme)]);
    const { diff, ...stats } = comparePngs(a, b, DIFF_FILL[scheme]);
    const file = compareDiffPath(dir, query.frame, query.a, query.b, theme, scheme);
    await mkdir(dirname(file), { recursive: true });
    await writeFileAtomic(file, PNG.sync.write(diff));
    return { project: runtime.state.ref, frame: query.frame, a: query.a, b: query.b, theme, ...stats };
  }

  /** Đường dẫn ảnh diff; chưa có trong `.studio/compare/` thì so ngay rồi trả. */
  async getCompareDiffFile(workspace: string, slug: string, query: CompareQuery): Promise<string> {
    const runtime = this.#requireProject(workspace, slug);
    const theme = this.#validTheme(runtime, query.theme);
    const file = compareDiffPath(runtime.state.dir, query.frame, query.a, query.b, theme, query.scheme ?? 'light');
    if (!(await access(file).then(() => true, () => false))) await this.compare(workspace, slug, query);
    return file;
  }

  /** Ảnh 2x của một phiên bản cho lớp phủ So sánh, tìm cùng thứ tự với `compare`. */
  async getCompareImageFile(workspace: string, slug: string, query: CompareImageQuery): Promise<string> {
    const runtime = this.#requireProject(workspace, slug);
    return this.#compareSnapshotFile(runtime.state.dir, query.frame, query.version, this.#validTheme(runtime, query.theme));
  }

  /** Ảnh 2x để so: ảnh đã chốt trong `reviews/round-NN/snapshots/` (vòng mới nhất trước), rồi tới `.studio/snapshots/`. */
  async #compareSnapshotFile(dir: string, frame: string, version: string, theme: Theme): Promise<string> {
    const rounds = (await readdir(join(dir, 'reviews')).catch(() => []))
      .flatMap((name) => roundOfDirName(name) ?? [])
      .sort((x, y) => y - x);
    const candidates = [...rounds.map((round) => join(dir, reviewSnapshotRel(round, frame, version, theme))), snapshotPath(dir, frame, version, theme, SNAPSHOT_LEVEL)];
    for (const file of candidates) {
      if (await access(file).then(() => true, () => false)) return file;
    }
    throw new StudioError('SNAPSHOT_NOT_FOUND', `Chưa có ảnh 2x của ${frame} ở phiên bản ${version}, theme ${theme}`);
  }

  async #compareSnapshot(dir: string, frame: string, version: string, theme: Theme): Promise<PNG> {
    return PNG.sync.read(await readFile(await this.#compareSnapshotFile(dir, frame, version, theme)));
  }

  #reviewProject(runtime: ProjectRuntime): ReviewProject {
    const { state } = runtime;
    return { ref: state.ref, dir: state.dir, project: state.project as Project, frames: listFrames(state), fallback: (rel) => state.file(rel) };
  }

  /**
   * Đọc ngay các file review vừa ghi vào index rồi phát `review.updated` cho từng vòng đổi, để GET ngay sau lệnh CLI thấy bản mới.
   * Watcher bắt lại chính các file này sau đó không thấy gì đổi nên không phát lại.
   */
  async #syncReviews(runtime: ProjectRuntime, rels: string[], rounds: number[] = []): Promise<void> {
    await this.#serialize(runtime.state.ref, async () => {
      const touched = new Set(rounds);
      for (const rel of rels) if (await runtime.state.refresh(rel)) touched.add(roundOfRel(rel) as number);
      for (const round of touched) this.#emit({ event: 'review.updated', data: { project: runtime.state.ref, round } });
    });
  }

  // ---- Client đang xem gì -----------------------------------------------------------------------------

  setViewport(client: object, data: ViewportVisible): void {
    this.#viewports.set(client, { project: data.project, frames: new Set(data.frames) });
    if (!data.theme) return;
    for (const [ref, runtime] of this.#projects) {
      const targeted = data.project ? ref === data.project : data.frames.some((id) => runtime.frames.has(id));
      if (targeted && (runtime.state.project?.themes as readonly string[] | undefined)?.includes(data.theme)) this.#viewedTheme.set(ref, data.theme);
    }
  }

  clearViewport(client: object): void {
    this.#viewports.delete(client);
  }

  // ---- Theo dõi file ----------------------------------------------------------------------------------

  #onFileEvent(event: WatchEvent, path: string): void {
    if (this.#stopped) return;
    const segments = relative(this.workspacesRoot, path).split(sep);
    const workspace = segments[0];
    if (!workspace) return;
    if (segments.length === 2 && segments[1] === 'workspace.json') {
      this.#track(this.#refreshWorkspace(workspace));
      return;
    }
    if (segments[1] !== 'projects' || !segments[2]) return;
    const key = `${workspace}/${segments[2]}`;
    const rel = segments.slice(3).join('/');
    const pending = this.#pendingFor(key);
    if (rel === '') {
      if (event === 'addDir' || event === 'unlinkDir') pending.rescan = true;
    } else {
      pending.rels.add(rel);
    }
    if (!this.#initializing) this.#schedule(key);
  }

  #pendingFor(key: string): Pending {
    let pending = this.#pending.get(key);
    if (!pending) {
      pending = { rels: new Set(), rescan: false };
      this.#pending.set(key, pending);
    }
    return pending;
  }

  #schedule(key: string): void {
    clearTimeout(this.#timers.get(key));
    const timer = setTimeout(() => {
      this.#timers.delete(key);
      this.#track(this.#serialize(key, () => this.#flush(key, false)));
    }, this.#debounceMs);
    this.#timers.set(key, timer);
  }

  #track<T>(promise: Promise<T>): void {
    const tracked = promise.catch(() => undefined).finally(() => this.#inflight.delete(tracked));
    this.#inflight.add(tracked);
  }

  /** Mỗi project một lượt flush tại một thời điểm. */
  #serialize(key: string, work: () => Promise<void>): Promise<void> {
    const previous = this.#chains.get(key) ?? Promise.resolve();
    const next = previous.then(work, work);
    const settled = next.catch(() => undefined);
    this.#chains.set(key, settled);
    void settled.then(() => {
      if (this.#chains.get(key) === settled) this.#chains.delete(key);
    });
    return next;
  }

  async #refreshWorkspace(slug: string): Promise<void> {
    try {
      const text = await readFile(join(workspaceDir(this.home, slug), 'workspace.json'), 'utf8');
      const result = WorkspaceSchema.safeParse(JSON.parse(text));
      if (result.success) this.#workspaces.set(slug, result.data);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') this.#workspaces.delete(slug);
      // File hỏng hoặc ghi dở: giữ bản hợp lệ gần nhất.
    }
  }

  async #flush(key: string, initial: boolean): Promise<void> {
    const pending = this.#pending.get(key) ?? { rels: new Set<string>(), rescan: false };
    this.#pending.delete(key);
    const [workspace, slug] = key.split('/') as [string, string];
    const dir = projectDir(this.home, workspace, slug);

    if (!(await stat(dir).then((s) => s.isDirectory(), () => false))) {
      this.#projects.delete(key);
      return;
    }
    let runtime = this.#projects.get(key);
    if (!runtime) {
      runtime = { state: new ProjectState(workspace, slug, dir), announced: false, errorSignature: '[]', inputs: '', frames: new Map() };
      this.#projects.set(key, runtime);
    }
    const { state } = runtime;

    let changed = false;
    const reviewRounds = new Set<number>();
    if (pending.rescan) changed = await state.rescan();
    else {
      for (const rel of pending.rels) {
        if (isCommentRel(rel)) await this.#syncComment(runtime, rel, initial);
        else if (roundOfRel(rel) !== undefined) {
          // File JSON chỉ tính khi bản hợp lệ hoặc lỗi của nó đổi; file khác (ảnh chốt) đổi là vòng đổi.
          if ((await state.refresh(rel)) || !schemaNameFor(rel)) reviewRounds.add(roundOfRel(rel) as number);
        } else changed = (await state.refresh(rel)) || changed;
      }
    }

    const project = state.project;
    const wasAnnounced = runtime.announced;
    if (project) runtime.announced = true;
    if (!initial && project && !wasAnnounced) this.#emit({ event: 'project.created', data: { project: key, name: project.name } });
    else if (!initial && changed && wasAnnounced) this.#emit({ event: 'project.updated', data: { project: key } });

    const errorSignature = JSON.stringify(state.errors());
    if (errorSignature !== runtime.errorSignature) {
      runtime.errorSignature = errorSignature;
      if (!initial) this.#emit({ event: 'project.error', data: { project: key, errors: state.errors() } });
    }
    if (!initial) for (const round of reviewRounds) this.#emit({ event: 'review.updated', data: { project: key, round } });

    if (!project) {
      runtime.frames.clear();
      return;
    }
    const frameRels = new Set([...pending.rels].filter((rel) => !isReviewSnapshotRel(rel)));
    await this.#refreshFrames(key, runtime, project, frameRels, initial);
  }

  async #refreshFrames(key: string, runtime: ProjectRuntime, project: Project, rels: Set<string>, initial: boolean): Promise<void> {
    const frames = listFrames(runtime.state);
    for (const id of runtime.frames.keys()) if (!frames.some((frame) => frame.id === id)) runtime.frames.delete(id);

    const touched = new Set<string>();
    let all = false;
    let force = false;
    for (const rel of rels) {
      const [first, second] = rel.split('/');
      if (first === 'system' || first === 'tokens') {
        all = true;
        force = !initial;
      }
      else if (rel === 'project.json') all = true;
      else if (first === 'screens') {
        const id = frameIdForFile(frames, rel);
        if (id) touched.add(id);
        else for (const frame of frames) if (frame.screen === second) touched.add(frame.id);
      }
    }

    // Đầu vào của luật ngoài phiên bản frame đổi (fixtures, glossary, SOURCES, danh sách frame, themes): mọi frame phải xét lại khoá.
    const inputs = await hashProjectInputs(runtime.state.dir, project, frames);
    if (inputs !== runtime.inputs) {
      runtime.inputs = inputs;
      all = true;
    }

    const jobs: RenderJob[] = [];
    // Màn → phiên bản mới của frame đầu tiên đổi trong lượt này.
    const edited = new Map<string, string>();
    for (const frame of frames) {
      let known = runtime.frames.get(frame.id);
      const isNew = !known;
      if (!known) {
        known = { version: null, inputs: null, results: new Map() };
        runtime.frames.set(frame.id, known);
      }
      if (!isNew && !all && !touched.has(frame.id)) continue;

      const version = await computeFrameVersion(runtime.state.dir, frame);
      if (version === null) {
        this.#recordMissing(key, project, frame, known, initial);
        continue;
      }
      const versionChanged = version !== known.version;
      if (versionChanged && !initial && known.version !== null && frame.screen && !edited.has(frame.screen)) edited.set(frame.screen, version);
      known.version = version;
      known.inputs = frameInputsKey(inputs, frame.screen ? runtime.state.file<Screen>(screenRel(frame.screen)) : undefined);
      if (versionChanged && !initial) this.#emit({ event: 'frame.changed', data: { project: key, id: frame.id, version } });
      for (const theme of project.themes) {
        const result = known.results.get(theme);
        if (!force && !versionChanged && result?.version === version && result.inputs === known.inputs) continue;
        jobs.push({ key: `${key}|${frame.id}|${theme}`, ref: key, frameId: frame.id, version, inputs: known.inputs, theme, force, warmup: initial, announce: !initial });
      }
    }
    this.#scheduler.enqueueMany(jobs);
    for (const [code, version] of edited) await this.#revertApproved(runtime, code, version);
  }

  /** Màn `approved` có frame đổi phiên bản thì về `in-review`: ghi `screen.json`, thêm dòng vào `status-log.jsonl`, phát `project.updated` (AC19). */
  async #revertApproved(runtime: ProjectRuntime, code: string, version: string): Promise<void> {
    const rel = screenRel(code);
    const now = new Date();
    try {
      const { written } = await updateScreenFile(
        runtime.state.dir,
        code,
        (current) => (current.status === 'approved' ? { ...current, status: 'in-review' } : undefined),
        { now, fallback: () => runtime.state.file<Screen>(rel) },
      );
      if (!written) return;
      await appendStatusLog(runtime.state.dir, { at: now.toISOString(), screen: code, from: 'approved', to: 'in-review', reason: 'file-changed', version });
      await this.#syncScreen(runtime, rel);
    } catch (error) {
      // Màn chưa có `screen.json` hợp lệ thì không có trạng thái để đổi.
      if (!(error instanceof StudioError && error.code === 'SCREEN_NOT_FOUND')) throw error;
    }
  }

  #recordMissing(key: string, project: Project, frame: FrameRecord, known: FrameRuntime, initial: boolean): void {
    known.version = null;
    known.inputs = null;
    const error: RenderErrorRecord = { code: 'FILE_MISSING', file: frame.file, message: `Không tìm thấy file ${frame.file}` };
    for (const theme of project.themes) {
      const before = known.results.get(theme);
      known.results.set(theme, { version: null, inputs: null, status: 'error', error });
      if (initial || (before?.status === 'error' && before.error.code === error.code && before.error.file === error.file)) continue;
      this.#emit({ event: 'frame.error', data: { project: key, id: frame.id, version: null, theme, ...error } });
    }
  }

  // ---- Renderer ---------------------------------------------------------------------------------------

  #priorityOf(job: RenderJob): number {
    if (job.theme === this.#viewedThemeOf(job.ref)) {
      if (this.#isVisible(job.ref, job.frameId)) return 0;
      if (!job.warmup) return 1;
    }
    return 2;
  }

  #isVisible(ref: string, frameId: string): boolean {
    for (const viewport of this.#viewports.values()) {
      if ((viewport.project === undefined || viewport.project === ref) && viewport.frames.has(frameId)) return true;
    }
    return false;
  }

  #viewedThemeOf(ref: string): Theme | undefined {
    const themes = this.#projects.get(ref)?.state.project?.themes as readonly Theme[] | undefined;
    const viewed = this.#viewedTheme.get(ref);
    return viewed && themes?.includes(viewed) ? viewed : themes?.[0];
  }

  async #runJob(job: RenderJob): Promise<void> {
    try {
      await this.#render(job);
    } finally {
      this.#settle(job.key);
    }
  }

  async #render(job: RenderJob): Promise<void> {
    const runtime = this.#projects.get(job.ref);
    const frame = runtime && listFrames(runtime.state).find((candidate) => candidate.id === job.frameId);
    const known = runtime?.frames.get(job.frameId);
    if (!runtime || !frame || !known || known.version !== job.version || known.inputs !== job.inputs) return;

    const dir = runtime.state.dir;
    const images = SNAPSHOT_LEVELS.map((level) => snapshotPath(dir, frame.id, job.version, job.theme, level));
    const checks = checksPath(dir, frame.id, job.version, job.theme);
    const nodes = nodesPath(dir, frame.id, job.version, job.theme);

    let result: RenderResult;
    let rendered = false;
    const cached = job.force || job.capture ? undefined : await this.#readCachedChecks(images, checks, nodes, frame.id, job);
    if (cached) {
      result = this.#okResult(frame.id, job, cached);
    } else {
      try {
        const { width, height } = DEVICES[frame.device];
        const themes = (runtime.state.project as Project).themes;
        const output = await this.#renderer.render({
          frame: frame.id,
          version: job.version,
          theme: job.theme,
          projectDir: dir,
          file: join(dir, frame.file),
          device: frame.device,
          width,
          height,
          colorOnly: job.theme !== themes[0],
          facts: job.theme === themes[0],
          ...(job.capture && { png1x: true }),
        });
        const stored: FrameChecks = { ...output.checks, inputs: job.inputs };
        await mkdir(join(images[0] as string, '..'), { recursive: true });
        for (const [index, level] of SNAPSHOT_LEVELS.entries()) await writeFileAtomic(images[index] as string, output.images[level]);
        await mkdir(join(checks, '..'), { recursive: true });
        await writeJsonAtomic(checks, stored);
        await mkdir(join(nodes, '..'), { recursive: true });
        await writeJsonAtomic(nodes, output.nodes);
        if (output.facts) {
          const facts = factsPath(dir, frame.id, job.version, job.theme);
          await mkdir(join(facts, '..'), { recursive: true });
          await writeJsonAtomic(facts, output.facts);
        }
        result = this.#okResult(frame.id, job, stored);
        rendered = true;
        job.capture?.(output);
      } catch (error) {
        result = { version: job.version, inputs: job.inputs, status: 'error', error: errorRecord(error, frame.file) };
        rendered = true;
      }
    }

    // Frame đã đổi trong lúc chụp: kết quả này cũ, việc mới đã nằm trong hàng đợi.
    if (this.#stopped || known.version !== job.version || known.inputs !== job.inputs) return;
    known.results.set(job.theme, result);
    if (!rendered && !job.announce) return;

    const base = { project: job.ref, id: frame.id, version: job.version, theme: job.theme };
    if (result.status === 'ok') {
      this.#emit({ event: 'frame.snapshot', data: { ...base, levels: SNAPSHOT_LEVELS } });
      this.#emit({ event: 'frame.checks', data: { ...base, counts: result.counts } });
    } else {
      this.#emit({ event: 'frame.error', data: { ...base, ...result.error } });
    }
  }

  #okResult(frameId: string, job: RenderJob, checks: FrameChecks): RenderResult {
    const root = rootNodeOf(frameId);
    return {
      version: job.version,
      inputs: job.inputs,
      status: 'ok',
      counts: checks.counts,
      findings: checks.findings.map((finding) => ({ rule: finding.rule, severity: finding.severity, node: finding.node ?? root })),
    };
  }

  /** Kết quả đã lưu chỉ đủ khi có cả ba mức ảnh, checks và nodes (AC20), và `checks` cùng phiên bản lẫn khoá đầu vào (AC9). */
  async #readCachedChecks(images: string[], checks: string, nodes: string, frame: string, job: RenderJob): Promise<FrameChecks | undefined> {
    try {
      for (const image of images) await access(image);
      await access(nodes);
      const parsed = FrameChecksSchema.safeParse(JSON.parse(await readFile(checks, 'utf8')));
      const valid = parsed.success && parsed.data.frame === frame && parsed.data.version === job.version && parsed.data.theme === job.theme && parsed.data.inputs === job.inputs;
      return valid ? parsed.data : undefined;
    } catch {
      return undefined;
    }
  }

  #notifyBusy(): void {
    if (this.#busyTimer || this.#stopped) return;
    this.#busyTimer = setTimeout(() => {
      this.#busyTimer = undefined;
      const queue = this.#scheduler.waiting;
      if (queue === this.#lastBusy) return;
      this.#lastBusy = queue;
      this.#emit({ event: 'server.busy', data: { queue } });
    }, BUSY_NOTIFY_MS);
    this.#busyTimer.unref();
  }

  #emit(event: ServerEvent): void {
    for (const listener of this.#listeners) {
      try {
        listener(event);
      } catch {
        // Một người nghe lỗi không làm hỏng các người nghe khác.
      }
    }
  }

  // ---- Tra cứu ----------------------------------------------------------------------------------------

  #requireWorkspace(workspace: string): void {
    if (!this.#workspaces.has(workspace)) throw new StudioError('WORKSPACE_NOT_FOUND', `Workspace "${workspace}" chưa tồn tại`);
  }

  #requireProject(workspace: string, slug: string): ProjectRuntime {
    this.#requireWorkspace(workspace);
    const runtime = this.#projects.get(`${workspace}/${slug}`);
    if (!runtime?.state.project) throw new StudioError('PROJECT_NOT_FOUND', `Project "${workspace}/${slug}" chưa tồn tại`);
    return runtime;
  }

  #validTheme(runtime: ProjectRuntime, theme: Theme | undefined): Theme {
    const themes: readonly Theme[] = (runtime.state.project as Project).themes;
    if (theme && !themes.includes(theme)) throw new StudioError('INVALID_THEME', `Project không có theme "${theme}"`);
    return theme ?? (themes[0] as Theme);
  }

  /** Project của workspace để liệt kê: hợp lệ, hoặc chưa từng đọc được `project.json` (hiện thành card lỗi đọc). */
  #listedOf(workspace: string): ProjectRuntime[] {
    return [...this.#projects.values()]
      .filter((runtime) => runtime.state.workspace === workspace && (runtime.state.project || runtime.state.errors().length > 0))
      .sort((a, b) => a.state.slug.localeCompare(b.state.slug));
  }

  #summary(runtime: ProjectRuntime): ProjectSummary {
    const project = runtime.state.project;
    if (!project) {
      return {
        slug: runtime.state.slug,
        name: runtime.state.slug,
        status: 'active',
        platforms: [],
        themes: [],
        screenCount: 0,
        openComments: 0,
        blockingErrors: 0,
        updatedAt: new Date(0).toISOString(),
        path: runtime.state.dir,
        unreadable: true,
        errors: runtime.state.errors(),
      };
    }
    let blockingErrors = 0;
    for (const [frameId, frame] of runtime.frames) {
      const waivers = this.#waiversOf(runtime, frameId);
      for (const theme of project.themes) {
        const result = frame.results.get(theme);
        if (result?.status !== 'ok' || result.version !== frame.version || result.inputs !== frame.inputs) continue;
        blockingErrors += result.findings.filter((finding) => finding.severity === 'block' && !findWaiver(waivers, frameId, finding)).length;
      }
    }
    return {
      slug: project.slug,
      name: project.name,
      status: project.status,
      platforms: project.platforms,
      themes: project.themes,
      ...(project.coverFrame && { coverFrame: project.coverFrame }),
      screenCount: runtime.state.screens().length,
      openComments: runtime.state.comments().filter((comment) => comment.status === 'open').length,
      blockingErrors,
      updatedAt: project.updatedAt,
      path: runtime.state.dir,
      unreadable: false,
      errors: runtime.state.errors(),
    };
  }
}

export async function createStudioCore(options: StudioCoreOptions): Promise<StudioCore> {
  return new StudioCore(options);
}
