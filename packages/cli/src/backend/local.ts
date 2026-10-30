import { constants } from 'node:os';
import { join } from 'node:path';
import type {
  FrameFacts,
  ProjectWideChecksResponse,
  RenderErrorRecord,
  Screen,
  ScreenStatus,
  SnapshotReviewBody,
  SnapshotReviewResponse,
  StartReviewBody,
  StartReviewResponse,
  SubmitReviewBody,
  SubmitReviewResponse,
} from '@studio/contract';
import { DEVICES, runProjectWideChecks } from '@studio/checks';
import {
  GateBlockedStudioError,
  StudioError,
  computeFrameVersion,
  findWaiver,
  gateReview,
  readScreenFile,
  screenRel,
  snapshotReviewRound,
  startReviewRound,
  submitReviewFrame,
  writeScreenStatus,
  type Actor,
  type FrameRecord,
  type ReviewProject,
} from '@studio/core';
import { ChromiumPool, RenderError, type FrameRenderer, type RenderOutput } from '@studio/renderer';
import { createLimiter } from '../limit.js';
import type { CliIo } from '../io.js';
import type { ProjectRef } from '../args.js';
import { loadLocalProject, type LocalProject } from './local-project.js';
import type { CheckOutcome, ProjectBackend, ProjectInfo, SnapOutcome, StatusResult, Theme } from './types.js';

/** CLI không phải người: `approved` chỉ human đặt được (AC27, AC28). */
const CLI_ACTOR: Actor = { kind: 'agent', name: 'cli' };

const EXIT_SIGNALS = ['SIGINT', 'SIGTERM'] as const;

type Rendered = { version: string; output: RenderOutput } | { error: RenderErrorRecord };

const errorRecord = (error: unknown, file: string): RenderErrorRecord =>
  error instanceof RenderError ? { code: error.code, file: error.file, message: error.message } : { code: 'RENDER_FAILED', file, message: (error as Error).message };

/** Chế độ server tắt: gọi thẳng `@studio/renderer` (kéo theo `@studio/checks`), không có Nest và không ghi `.studio/`. */
export class LocalBackend implements ProjectBackend {
  readonly mode = 'local';
  readonly #renderer: FrameRenderer;
  readonly #limit: ReturnType<typeof createLimiter>;

  private constructor(
    private readonly local: LocalProject,
    private readonly ref: string,
    createRenderer: () => FrameRenderer,
  ) {
    this.#renderer = createRenderer();
    this.#limit = createLimiter(this.#renderer.concurrency);
    for (const signal of EXIT_SIGNALS) process.on(signal, this.#onSignal);
  }

  /** ChromiumPool không để Playwright bắt tín hiệu, nên Ctrl+C phải tự đóng Chromium để nó không mồ côi. */
  readonly #onSignal = (signal: NodeJS.Signals): void => {
    void this.close().finally(() => process.exit(128 + constants.signals[signal]));
  };

  static async open(home: string, ref: ProjectRef, io: Pick<CliIo, 'createRenderer'>): Promise<LocalBackend> {
    const local = await loadLocalProject(home, ref);
    return new LocalBackend(local, `${ref.workspace}/${ref.slug}`, io.createRenderer ?? (() => new ChromiumPool()));
  }

  async info(): Promise<ProjectInfo> {
    return { ref: this.ref, themes: [...this.local.project.themes], frames: this.local.frames.map((frame) => frame.id) };
  }

  async check(frame: string, theme: Theme): Promise<CheckOutcome> {
    const record = this.#frame(frame);
    const rendered = await this.#render(record, theme);
    if ('error' in rendered) return { status: 'error', error: rendered.error };
    const waivers = this.#waivers(record);
    const counts = { block: 0, should: 0, hint: 0 };
    const findings = rendered.output.checks.findings.map((finding) => {
      const waiver = findWaiver(waivers, record.id, finding);
      if (!waiver) counts[finding.severity] += 1;
      return { ...finding, waived: waiver !== undefined, ...(waiver && { waiver }) };
    });
    return { status: 'ready', checks: { ...rendered.output.checks, findings, counts } };
  }

  async snap(frame: string, theme: Theme): Promise<SnapOutcome> {
    const record = this.#frame(frame);
    const rendered = await this.#render(record, theme, { png1x: true });
    if ('error' in rendered) return { status: 'error', error: rendered.error };
    const { output, version } = rendered;
    if (!output.png1x) return { status: 'error', error: { code: 'RENDER_FAILED', file: record.file, message: 'Renderer không trả ảnh 1x' } };
    return { status: 'ready', version, png1x: output.png1x, png2x: output.images['2x'] };
  }

  /** Vẽ mọi frame màn hình ở theme đầu kèm số đo xuyên màn, rồi chạy luật C-XF như server. */
  async checkProjectWide(): Promise<ProjectWideChecksResponse> {
    const theme = this.local.project.themes[0] as Theme;
    const frames = this.local.frames.filter((frame) => frame.kind !== 'system');
    const rendered = await Promise.all(frames.map(async (record) => ({ record, rendered: await this.#render(record, theme, { facts: true }) })));
    const facts: FrameFacts[] = [];
    const errors: NonNullable<ProjectWideChecksResponse['errors']> = [];
    for (const { record, rendered: result } of rendered) {
      if ('error' in result) errors.push({ frame: record.id, ...result.error });
      else if (result.output.facts) facts.push(result.output.facts);
      else errors.push({ frame: record.id, code: 'RENDER_FAILED', file: record.file, message: 'Renderer không trả số đo xuyên màn' });
    }
    const result = await runProjectWideChecks({ projectDir: this.local.dir, frames: frames.map((frame) => frame.id), facts });
    return { project: this.ref, theme, ranAt: new Date().toISOString(), ...result, ...(errors.length > 0 && { errors }) };
  }

  async setStatus(frame: string, status: ScreenStatus): Promise<StatusResult> {
    const record = this.#frame(frame);
    const code = record.screen;
    if (!code) throw new StudioError('SCREEN_NOT_FOUND', `Frame "${frame}" không thuộc màn nào`);
    if (status === 'approved') throw new StudioError('STATUS_FORBIDDEN', 'Chỉ human được đặt trạng thái approved');
    const fallback = () => this.local.state.file<Screen>(screenRel(code));
    const current = (await readScreenFile(this.local.dir, code)) ?? fallback();
    if (!current) throw new StudioError('SCREEN_NOT_FOUND', `Không có màn "${code}" trong project`);
    if (current.status === status) return { frame, status, updatedAt: current.updatedAt };

    if (status === 'in-review') {
      const gate = await gateReview({
        frames: this.local.frames.filter((candidate) => candidate.screen === code).map((candidate) => candidate.id),
        themes: this.local.project.themes,
        waivers: current.waivers,
        load: (id, theme) => this.check(id, theme),
      });
      if (!gate.ok) throw new GateBlockedStudioError(gate.blocking);
    }
    const { screen } = await writeScreenStatus(this.local.dir, code, status, CLI_ACTOR, { fallback });
    return { frame, status: screen.status, updatedAt: screen.updatedAt };
  }

  startReview(body: StartReviewBody): Promise<StartReviewResponse> {
    return startReviewRound(this.#reviewProject(), body);
  }

  submitReview(body: SubmitReviewBody): Promise<SubmitReviewResponse> {
    return submitReviewFrame(this.#reviewProject(), body);
  }

  /** Ảnh chưa có trong `.studio/` thì chụp bằng renderer cục bộ (không ghi `.studio/`). */
  snapshotReview(body: SnapshotReviewBody): Promise<SnapshotReviewResponse> {
    return snapshotReviewRound(this.#reviewProject(), body, async (frame, theme) => {
      const outcome = await this.snap(frame.id, theme);
      return outcome.status === 'ready' ? { version: outcome.version, png: outcome.png2x } : { error: outcome.error };
    });
  }

  #reviewProject(): ReviewProject {
    const { dir, project, frames, state } = this.local;
    return { ref: this.ref, dir, project, frames, fallback: (rel) => state.file(rel) };
  }

  close(): Promise<void> {
    for (const signal of EXIT_SIGNALS) process.off(signal, this.#onSignal);
    return this.#renderer.close();
  }

  #frame(id: string): FrameRecord {
    const record = this.local.frames.find((frame) => frame.id === id);
    if (!record) throw new StudioError('FRAME_NOT_FOUND', `Không có frame "${id}" trong project`);
    return record;
  }

  #waivers(record: FrameRecord): Screen['waivers'] {
    return (record.screen && this.local.state.file<Screen>(screenRel(record.screen))?.waivers) || [];
  }

  /** Chụp và kiểm một (frame, theme). Theme đầu của project chạy đủ luật, theme sau chỉ luật phụ thuộc màu (như server). */
  #render(record: FrameRecord, theme: Theme, extra: { png1x?: boolean; facts?: boolean } = {}): Promise<Rendered> {
    return this.#limit(async () => {
      const { dir, project } = this.local;
      const version = await computeFrameVersion(dir, record);
      if (version === null) return { error: { code: 'FILE_MISSING', file: record.file, message: `Không tìm thấy file ${record.file}` } };
      const { width, height } = DEVICES[record.device];
      try {
        const output = await this.#renderer.render({
          frame: record.id,
          version,
          theme,
          projectDir: dir,
          file: join(dir, record.file),
          device: record.device,
          width,
          height,
          colorOnly: theme !== project.themes[0],
          ...extra,
        });
        return { version, output };
      } catch (error) {
        return { error: errorRecord(error, record.file) };
      }
    });
  }
}
