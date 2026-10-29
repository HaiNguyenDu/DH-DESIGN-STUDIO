import { access, mkdir, readFile, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import {
  FrameChecksSchema,
  ProjectSchema,
  WorkspaceSchema,
  type CanvasFrame,
  type CanvasResponse,
  type CheckCounts,
  type CreateProjectBody,
  type FrameChecksResponse,
  type PatchProjectBody,
  type Project,
  type ProjectSummary,
  type RenderErrorRecord,
  type ServerEvent,
  type ViewportVisible,
  type Workspace,
  type WorkspaceSummary,
} from '@studio/contract';
import { ChromiumPool, RenderError, type ChromiumPoolOptions, type FrameRenderer } from '@studio/renderer';
import { writeFileAtomic, writeJsonAtomic } from './atomic-write.js';
import { layoutCanvas } from './canvas-layout.js';
import { StudioError } from './errors.js';
import { computeFrameVersion, frameIdForFile, listFrames, type FrameRecord } from './frames.js';
import { projectDir, workspaceDir, workspacesDir } from './home.js';
import { JobScheduler } from './job-scheduler.js';
import { ProjectState } from './project-state.js';
import { createProject } from './project.js';
import { DEVICES } from './templates/base-css.js';
import { startWatcher, type StudioWatcher, type WatchEvent } from './watcher.js';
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
const SNAPSHOT_LEVEL = '2x';

export const snapshotPath = (dir: string, frame: string, version: string, theme: string, level: string) =>
  join(dir, '.studio', 'snapshots', frame, version, `${theme}@${level}.png`);
export const checksPath = (dir: string, frame: string, version: string, theme: string) => join(dir, '.studio', 'checks', frame, version, `${theme}.json`);

const errorRecord = (error: unknown, fallbackFile: string): RenderErrorRecord =>
  error instanceof RenderError
    ? { code: error.code, file: error.file, message: error.message }
    : { code: 'RENDER_FAILED', file: fallbackFile, message: (error as Error).message };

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
    await Promise.all([...this.#inflight, ...this.#chains.values()]);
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
    return { project: runtime.state.ref, name: project.name, theme, themes: [...project.themes], pages, errors: runtime.state.errors() };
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
    const exists = level === SNAPSHOT_LEVEL && (await access(file).then(() => true, () => false));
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
    else for (const rel of pending.rels) changed = (await state.refresh(rel)) || changed;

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
      if (first === 'system' || first === 'tokens') all = force = true;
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
    const png = snapshotPath(dir, frame.id, job.version, job.theme, SNAPSHOT_LEVEL);
    const checks = checksPath(dir, frame.id, job.version, job.theme);

    let result: RenderResult;
    let rendered = false;
    const cached = job.force ? undefined : await this.#readCachedChecks(png, checks, frame.id, job.version, job.theme);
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
        await mkdir(join(png, '..'), { recursive: true });
        await writeFileAtomic(png, output.png);
        await mkdir(join(checks, '..'), { recursive: true });
        await writeJsonAtomic(checks, output.checks);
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
      this.#emit({ event: 'frame.snapshot', data: { ...base, levels: [SNAPSHOT_LEVEL] } });
      this.#emit({ event: 'frame.checks', data: { ...base, counts: result.counts } });
    } else {
      this.#emit({ event: 'frame.error', data: { ...base, ...result.error } });
    }
  }

  async #readCachedChecks(png: string, checks: string, frame: string, version: string, theme: Theme): Promise<CheckCounts | undefined> {
    try {
      await access(png);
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
