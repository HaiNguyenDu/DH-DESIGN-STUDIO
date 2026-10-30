import { readFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FrameFactsSchema, ProjectFindingSchema, type ProjectWideChecksResponse } from '@studio/contract';
import { REF, WS, FakeRenderer, boot, cleanup, http, makeHome, stopAll } from './harness.js';
import type { RunningServer } from '../src/main.js';

let home: string;
let dir: string;
let server: RunningServer;
let fake: FakeRenderer;

const api = (path: string) => http(server.port, path);

beforeAll(async () => {
  ({ home, projectDir: dir } = await makeHome());
  fake = new FakeRenderer({ concurrency: 2 });
  // S08 không ai dẫn tới; S07 và S09 hiện khác giờ.
  fake.facts = (request) => ({
    navs: request.frame === 'S01' ? ['S02', 'S03', 'S04', 'S05', 'S07', 'S09'] : [],
    ...(['S07', 'S09'].includes(request.frame) && { fixtures: [{ key: 'exam.timeLeft', text: request.frame === 'S07' ? '14:32' : '14:30' }] }),
  });
  server = await boot(home, { core: { renderer: fake, debounceMs: 40 } });
  await server.core.idle();
}, 30_000);
afterAll(async () => {
  await stopAll();
  await cleanup(home);
});

describe('AC22: GET /api/projects/:ws/:p/checks/project-wide', () => {
  it('200: finding xuyên màn, counts, theme đầu; số đo chỉ ghi ở theme đầu và không có frame Design System', async () => {
    expect(server.core.getProjectWideChecks(WS, 'hoc-lai-o-to')).toBeNull();
    const res = await api(`/api/projects/${REF}/checks/project-wide`);
    expect(res.status).toBe(200);
    const body = res.json<ProjectWideChecksResponse>();
    expect(body).toMatchObject({ project: REF, theme: 'light', counts: { block: 1, should: 1, hint: 0 } });
    expect(body.errors).toBeUndefined();
    expect(body.findings.map((finding) => [finding.rule, finding.frames])).toEqual([
      ['C-XF-01', ['S09', 'S07']],
      ['C-XF-03', ['S08']],
    ]);
    for (const finding of body.findings) ProjectFindingSchema.parse(finding);

    const measured = await readdir(join(dir, '.studio/facts'));
    expect(measured.some((frame) => frame.startsWith('DS-'))).toBe(false);
    const [version] = await readdir(join(dir, '.studio/facts/S07'));
    expect(await readdir(join(dir, '.studio/facts/S07', version as string))).toEqual(['light.json']);
    FrameFactsSchema.parse(JSON.parse(await readFile(join(dir, '.studio/facts/S07', version as string, 'light.json'), 'utf8')));

    // Kết quả gần nhất được giữ trong core cho trang tổng quan.
    expect(server.core.getProjectWideChecks(WS, 'hoc-lai-o-to')).toEqual(body);
  });

  it('chạy lại dùng số đo đã lưu; file số đo mất thì vẽ lại đúng frame đó ở theme đầu', async () => {
    const before = fake.calls.length;
    expect((await api(`/api/projects/${REF}/checks/project-wide`)).status).toBe(200);
    expect(fake.calls.length).toBe(before);

    await rm(join(dir, '.studio/facts/S03'), { recursive: true, force: true });
    const res = await api(`/api/projects/${REF}/checks/project-wide`);
    expect(res.status).toBe(200);
    expect(fake.calls.slice(before).map((call) => [call.frame, call.theme, call.facts])).toEqual([['S03', 'light', true]]);
  });

  it('404 PROJECT_NOT_FOUND', async () => {
    const res = await api(`/api/projects/${WS}/khong-co/checks/project-wide`);
    expect(res.status).toBe(404);
    expect(res.json<{ code: string }>().code).toBe('PROJECT_NOT_FOUND');
  });
});
