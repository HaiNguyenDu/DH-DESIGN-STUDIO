import { cp, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { CheckFinding, FrameChecks } from '@studio/contract';
import type { FrameRenderer, RenderOutput, RenderRequest } from '@studio/renderer';
import { createWorkspace } from '../workspace.js';
import { projectDir } from '../home.js';

export const SAMPLE = resolve(import.meta.dirname, '../../../../fixtures/sample-project');
export const WS = 'starnest';
export const PROJECT = 'hoc-lai-o-to';

export const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

export type FindingSpec = Omit<CheckFinding, 'theme'>;

/** Renderer giả: đếm số lần gọi, trả kết quả đúng schema, vi phạm do test quyết định theo từng request. */
export class FakeRenderer implements FrameRenderer {
  readonly concurrency = 2;
  readonly requests: RenderRequest[] = [];
  findings: (request: RenderRequest) => FindingSpec[] = () => [];

  async start(): Promise<void> {}
  async close(): Promise<void> {}

  async render(request: RenderRequest): Promise<RenderOutput> {
    this.requests.push(request);
    const { frame, version, theme } = request;
    const findings = this.findings(request).map((finding) => ({ ...finding, theme }));
    const counts = { block: 0, should: 0, hint: 0 };
    for (const finding of findings) counts[finding.severity] += 1;
    const checks: FrameChecks = { schemaVersion: 1, frame, version, theme, ranAt: new Date().toISOString(), findings, counts };
    const bytes = new Uint8Array([1, 2, 3]);
    return { images: { '2x': bytes, '1x': bytes, '0.25x': bytes }, checks, nodes: { schemaVersion: 1, frame, version, theme, nodes: {} } };
  }

  callsFor(frame: string): RenderRequest[] {
    return this.requests.filter((request) => request.frame === frame);
  }
}

export interface Fixture {
  home: string;
  dir: string;
}

/** `$STUDIO_HOME` tạm với sample-project chép vào, chỉ giữ các màn trong `keep` cho nhanh. */
export async function makeProject(keep: string[] = ['S01', 'S07']): Promise<Fixture> {
  const home = await mkdtemp(join(tmpdir(), 'studio-core-'));
  await createWorkspace({ home, name: 'Starnest', slug: WS });
  const dir = projectDir(home, WS, PROJECT);
  await cp(SAMPLE, dir, { recursive: true });
  for (const name of await readdir(join(dir, 'screens'))) if (!keep.includes(name)) await rm(join(dir, 'screens', name), { recursive: true });
  return { home, dir };
}
