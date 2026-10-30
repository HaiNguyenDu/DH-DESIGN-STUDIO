import { readFileSync } from 'node:fs';
import { access, mkdir, readFile, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import {
  CommentSchema,
  FrameChecksSchema,
  FlowsSchema,
  FrameNodesSchema,
  ProjectSchema,
  WorkspaceSchema,
  type CanvasFrame,
  type CanvasResponse,
  type CheckCounts,
  type Comment,
  type CommentsResponse,
  type CreateCommentBody,
  type CreateProjectBody,
  type FrameChecksResponse,
  type FrameNodes,
  type PatchCommentBody,
  type PatchProjectBody,
  type Project,
  type ProjectSummary,
  type RenderErrorRecord,
  type ServerEvent,
  type SnapshotLevelName,
  type ViewportVisible,
  type Workspace,
  type WorkspaceSummary,
} from '@studio/contract';
import { ChromiumPool, RenderError, type ChromiumPoolOptions, type FrameRenderer } from '@studio/renderer';
import { writeFileAtomic, writeJsonAtomic } from './atomic-write.js';
import { layoutCanvas } from './canvas-layout.js';
import { applyStatusChange, commentRel, computePins, humanActor, isCommentRel, newMessage, type Actor } from './comment-rules.js';
import { StudioError } from './errors.js';
import { computeFrameVersion, frameIdForFile, listFrames, type FrameRecord } from './frames.js';
import { projectDir, workspaceDir, workspacesDir } from './home.js';
import { JobScheduler } from './job-scheduler.js';
import { ProjectState } from './project-state.js';
import { createProject } from './project.js';
import { DEVICES } from './templates/base-css.js';
import { startWatcher, type StudioWatcher, type WatchEvent } from './watcher.js';
import { newUlid } from './ulid.js';
import { createWorkspace } from './workspace.js';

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

type RenderResult = { version: string; status: 'ok'; counts: CheckCounts } | { version: string | null; status: 'error'; error: RenderErrorRecord };

interface FrameRuntime {
  version: string | null;
  results: Map<Theme, RenderResult>;
}

interface ProjectRuntime {
  state: ProjectState;
  announced: boolean;
  errorSignature: string;
  frames: Map<string, FrameRuntime>;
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
  theme: Theme;
  /** Vẽ lại dù đã có kết quả cho phiên bản này (sửa `system/` hay `tokens/`). */
  force: boolean;
  /** Việc nền lúc khởi động, không phải frame vừa bị sửa. */
  warmup: boolean;
  /** Báo sự kiện kể cả khi lấy từ kết quả đã lưu. */
  announce: boolean;
}

interface Viewport {
  project: string | undefined;
  frames: Set<string>;
}

const BUSY_NOTIFY_MS = 200;
const DEFAULT_DEBOUNCE_MS = 120;
const SNAPSHOT_LEVEL: SnapshotLevelName = '2x';
const SNAPSHOT_LEVELS: SnapshotLevelName[] = ['2x', '1x', '0.25x'];

/** 2x là PNG, hai mức nhỏ là WebP (docs/04 mục 5.2). */
export const snapshotPath = (dir: string, frame: string, version: string, theme: string, level: string) =>
  join(dir, '.studio', 'snapshots', frame, version, `${theme}@${level}.${level === SNAPSHOT_LEVEL ? 'png' : 'webp'}`);
export const nodesPath = (dir: string, frame: string, version: string, theme: string) => join(dir, '.studio', 'nodes', frame, version, `${theme}.json`);
export const checksPath = (dir: string, frame: string, version: string, theme: string) => join(dir, '.studio', 'checks', frame, version, `${theme}.json`);

const existing = (comment: Comment | undefined, id: string): Comment => {
  if (!comment) throw new StudioError('COMMENT_NOT_FOUND', `Không có comment "${id}" trong project`);
  return comment;
};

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
  readonly #commentChains = new Map<string, Promise<unknown>>();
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
    await Promise.all([...this.#inflight, ...this.#chains.values(), ...this.#commentChains.values()]);
    await this.#scheduler.stop();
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
          error: result?.status === 'error' ? result.error : null,
        };
      }),
    }));
    return { project: runtime.state.ref, name: project.name, theme, themes: [...project.themes], pages, flows: readFlows(runtime.state.dir), errors: runtime.state.errors() };
  }

  async getFrameChecks(workspace: string, slug: string, frameId: string, theme?: Theme): Promise<FrameChecksResponse> {
    const runtime = this.#requireProject(workspace, slug);
    const chosen = this.#validTheme(runtime, theme);
    const frame = runtime.frames.get(frameId);
    if (!frame) throw new StudioError('FRAME_NOT_FOUND', `Không có frame "${frameId}" trong project`);
    const result = frame.results.get(chosen);
    if (!result || result.version !== frame.version) return { frame: frameId, version: frame.version, theme: chosen, status: 'pending' };
    if (result.status === 'error') return { frame: frameId, version: result.version, theme: chosen, status: 'error', error: result.error };
    const parsed = FrameChecksSchema.safeParse(JSON.parse(await readFile(checksPath(runtime.state.dir, frameId, result.version, chosen), 'utf8')));
    if (!parsed.success) return { frame: frameId, version: result.version, theme: chosen, status: 'pending' };
    return { frame: frameId, version: result.version, theme: chosen, status: 'ready', checks: parsed.data };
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
    const now = new Date();
    const id = newUlid(now.getTime());
    const comment = CommentSchema.parse({
      schemaVersion: 1,
      id,
      project: runtime.state.ref,
      frame: body.frame,
      frameVersion,
      anchor: body.anchor,
      status: 'open',
      createdBy: actor,
      createdAt: now.toISOString(),
      messages: [newMessage(actor, body.body, now)],
    });
    return this.#writeComment(runtime, id, () => comment);
  }

  async addCommentMessage(workspace: string, slug: string, id: string, body: string, actor: Actor = humanActor()): Promise<Comment> {
    const runtime = this.#requireProject(workspace, slug);
    return this.#writeComment(runtime, id, (current) => {
      const comment = existing(current, id);
      return { ...comment, messages: [...comment.messages, newMessage(actor, body)] };
    });
  }

  /** Đổi trạng thái thread theo luật AC27 (`applyStatusChange`). */
  async setCommentStatus(workspace: string, slug: string, id: string, change: PatchCommentBody, actor: Actor = humanActor()): Promise<Comment> {
    const runtime = this.#requireProject(workspace, slug);
    return this.#writeComment(runtime, id, (current) => {
      const comment = existing(current, id);
      return applyStatusChange(comment, { ...change, actor, frameVersion: runtime.frames.get(comment.frame)?.version ?? comment.frameVersion });
    });
  }

  #frameVersion(runtime: ProjectRuntime, frame: string): string {
    const version = listFrames(runtime.state).some((candidate) => candidate.id === frame) ? runtime.frames.get(frame)?.version : undefined;
    if (!version) throw new StudioError('FRAME_NOT_FOUND', `Không có frame "${frame}" trong project`);
    return version;
  }

  /**
   * Ghi một comment, tuần tự theo từng comment: đọc bản hiện tại (trên đĩa, để không đè lên lần sửa tay chưa được watcher báo),
   * đổi, ghi nguyên tử, rồi đối chiếu vào index. Sự kiện chỉ do bước đối chiếu phát (`#syncComment`), nên lần ghi này và lần
   * watcher bắt lại chính nó chỉ cho một sự kiện.
   */
  async #writeComment(runtime: ProjectRuntime, id: string, change: (current: Comment | undefined) => Comment): Promise<Comment> {
    const rel = commentRel(id);
    const chainKey = `${runtime.state.ref}/${id}`;
    const previous = this.#commentChains.get(chainKey) ?? Promise.resolve();
    const run = async (): Promise<Comment> => {
      const current = await this.#readComment(runtime, rel);
      const next = CommentSchema.parse(change(current));
      await mkdir(join(runtime.state.dir, 'comments'), { recursive: true });
      await writeJsonAtomic(join(runtime.state.dir, rel), next);
      await this.#serialize(runtime.state.ref, () => this.#syncComment(runtime, rel, false));
      return next;
    };
    const next = previous.then(run, run);
    const settled = next.catch(() => undefined);
    this.#commentChains.set(chainKey, settled);
    void settled.then(() => {
      if (this.#commentChains.get(chainKey) === settled) this.#commentChains.delete(chainKey);
    });
    return next;
  }

  /** Bản hợp lệ của comment: từ đĩa, không đọc được hay sai schema thì bản hợp lệ gần nhất trong index. */
  async #readComment(runtime: ProjectRuntime, rel: string): Promise<Comment | undefined> {
    try {
      const parsed = CommentSchema.safeParse(JSON.parse(await readFile(join(runtime.state.dir, rel), 'utf8')));
      if (parsed.success) return parsed.data;
    } catch {
      // Chưa có file, hoặc đang ghi dở: dùng bản trong index.
    }
    return runtime.state.file<Comment>(rel);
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
      runtime = { state: new ProjectState(workspace, slug, dir), announced: false, errorSignature: '[]', frames: new Map() };
      this.#projects.set(key, runtime);
    }
    const { state } = runtime;

    let changed = false;
    if (pending.rescan) changed = await state.rescan();
    else {
      for (const rel of pending.rels) {
        if (isCommentRel(rel)) await this.#syncComment(runtime, rel, initial);
        else changed = (await state.refresh(rel)) || changed;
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

    if (!project) {
      runtime.frames.clear();
      return;
    }
    await this.#refreshFrames(key, runtime, project, pending.rels, initial);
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

    const jobs: RenderJob[] = [];
    for (const frame of frames) {
      let known = runtime.frames.get(frame.id);
      const isNew = !known;
      if (!known) {
        known = { version: null, results: new Map() };
        runtime.frames.set(frame.id, known);
      }
      if (!isNew && !all && !touched.has(frame.id)) continue;

      const version = await computeFrameVersion(runtime.state.dir, frame);
      if (version === null) {
        this.#recordMissing(key, project, frame, known, initial);
        continue;
      }
      const versionChanged = version !== known.version;
      known.version = version;
      if (versionChanged && !initial) this.#emit({ event: 'frame.changed', data: { project: key, id: frame.id, version } });
      for (const theme of project.themes) {
        const result = known.results.get(theme);
        if (!force && !versionChanged && result?.version === version) continue;
        jobs.push({ key: `${key}|${frame.id}|${theme}`, ref: key, frameId: frame.id, version, theme, force, warmup: initial, announce: !initial });
      }
    }
    this.#scheduler.enqueueMany(jobs);
  }

  #recordMissing(key: string, project: Project, frame: FrameRecord, known: FrameRuntime, initial: boolean): void {
    known.version = null;
    const error: RenderErrorRecord = { code: 'FILE_MISSING', file: frame.file, message: `Không tìm thấy file ${frame.file}` };
    for (const theme of project.themes) {
      const before = known.results.get(theme);
      known.results.set(theme, { version: null, status: 'error', error });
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
    const runtime = this.#projects.get(job.ref);
    const frame = runtime && listFrames(runtime.state).find((candidate) => candidate.id === job.frameId);
    const known = runtime?.frames.get(job.frameId);
    if (!runtime || !frame || !known || known.version !== job.version) return;

    const dir = runtime.state.dir;
    const images = SNAPSHOT_LEVELS.map((level) => snapshotPath(dir, frame.id, job.version, job.theme, level));
    const checks = checksPath(dir, frame.id, job.version, job.theme);
    const nodes = nodesPath(dir, frame.id, job.version, job.theme);

    let result: RenderResult;
    let rendered = false;
    const cached = job.force ? undefined : await this.#readCachedChecks(images, checks, nodes, frame.id, job.version, job.theme);
    if (cached) {
      result = { version: job.version, status: 'ok', counts: cached };
    } else {
      try {
        const { width, height } = DEVICES[frame.device];
        const output = await this.#renderer.render({
          frame: frame.id,
          version: job.version,
          theme: job.theme,
          projectDir: dir,
          file: join(dir, frame.file),
          device: frame.device,
          width,
          height,
        });
        await mkdir(join(images[0] as string, '..'), { recursive: true });
        for (const [index, level] of SNAPSHOT_LEVELS.entries()) await writeFileAtomic(images[index] as string, output.images[level]);
        await mkdir(join(checks, '..'), { recursive: true });
        await writeJsonAtomic(checks, output.checks);
        await mkdir(join(nodes, '..'), { recursive: true });
        await writeJsonAtomic(nodes, output.nodes);
        result = { version: job.version, status: 'ok', counts: output.checks.counts };
        rendered = true;
      } catch (error) {
        result = { version: job.version, status: 'error', error: errorRecord(error, frame.file) };
        rendered = true;
      }
    }

    // Frame đã đổi trong lúc chụp: kết quả này cũ, việc mới đã nằm trong hàng đợi.
    if (this.#stopped || known.version !== job.version) return;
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

  /** Kết quả đã lưu chỉ đủ khi có cả ba mức ảnh, checks và nodes (AC20). */
  async #readCachedChecks(images: string[], checks: string, nodes: string, frame: string, version: string, theme: Theme): Promise<CheckCounts | undefined> {
    try {
      for (const image of images) await access(image);
      await access(nodes);
      const parsed = FrameChecksSchema.safeParse(JSON.parse(await readFile(checks, 'utf8')));
      return parsed.success && parsed.data.frame === frame && parsed.data.version === version && parsed.data.theme === theme ? parsed.data.counts : undefined;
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
    const theme = this.#validTheme(runtime, undefined);
    let blockingErrors = 0;
    for (const frame of runtime.frames.values()) {
      const result = frame.results.get(theme);
      if (result?.status === 'ok' && result.version === frame.version) blockingErrors += result.counts.block;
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
