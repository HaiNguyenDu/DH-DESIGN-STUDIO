import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ReviewsResponse } from '@studio/contract';
import { REF, WS, FakeRenderer, WsClient, boot, cleanup, http, makeHome, stopAll } from './harness.js';
import type { RunningServer } from '../src/main.js';

let home: string;
let dir: string;
let server: RunningServer;

const api = (path: string, init?: Parameters<typeof http>[2]) => http(server.port, path, init);
const readJson = async (rel: string) => JSON.parse(await readFile(join(dir, rel), 'utf8'));

beforeAll(async () => {
  ({ home, projectDir: dir } = await makeHome());
  server = await boot(home, { core: { renderer: new FakeRenderer({ concurrency: 2 }), debounceMs: 40 } });
  await server.core.idle();
}, 30_000);
afterAll(async () => {
  await stopAll();
  await cleanup(home);
});

const NO_FIXES = { open: 0, fixed: 0, verified: 0 };

describe('AC16: GET /api/projects/:ws/:p/reviews', () => {
  it('đọc reviews/round-01 của sample-project: vòng, quy tắc, review từng frame, đếm fix, ảnh chốt', async () => {
    const res = await api(`/api/projects/${REF}/reviews`);
    expect(res.status).toBe(200);
    const body = res.json<ReviewsResponse>();
    const round = await readJson('reviews/round-01/round.json');
    const s03 = await readJson('reviews/round-01/frames/S03.json');
    const s07 = await readJson('reviews/round-01/frames/S07.json');
    expect(body).toEqual({
      project: REF,
      rounds: [
        {
          round: 1,
          status: 'open',
          startedAt: round.startedAt,
          rules: round.rules,
          frames: [
            { frame: 'S03', review: s03, fixes: { blocker: NO_FIXES, should: NO_FIXES, polish: NO_FIXES }, snapshots: [] },
            { frame: 'S07', review: s07, fixes: { blocker: { open: 1, fixed: 0, verified: 0 }, should: NO_FIXES, polish: NO_FIXES }, snapshots: [] },
            { frame: 'S07@het-gio', review: null, fixes: { blocker: NO_FIXES, should: NO_FIXES, polish: NO_FIXES }, snapshots: [] },
          ],
        },
      ],
    });
  });

  it('verdict tính lại lúc đọc: file ghi PASS mà blocker còn open thì trả REVISE; sửa file thì phát review.updated', async () => {
    const ws = await WsClient.connect(server.port);
    try {
      const from = ws.mark();
      const rel = 'reviews/round-01/frames/S07.json';
      await writeFile(join(dir, rel), JSON.stringify({ ...(await readJson(rel)), verdict: 'PASS' }, null, 2));
      await ws.waitFor('review.updated', (data) => data.project === REF && data.round === 1, { from });
      const body = (await api(`/api/projects/${REF}/reviews`)).json<ReviewsResponse>();
      expect(body.rounds[0]?.frames[1]?.review?.verdict).toBe('REVISE');
    } finally {
      await ws.close();
    }
  });

  it('project không có: 404; POST sai body: 400 kèm issues', async () => {
    expect((await api(`/api/projects/${WS}/khong-co/reviews`)).status).toBe(404);
    const bad = await api(`/api/projects/${REF}/reviews/start`, { method: 'POST', body: { frames: [] } });
    expect(bad.status).toBe(400);
    expect(bad.json()).toMatchObject({ code: 'VALIDATION_FAILED', issues: [{ path: ['frames'] }] });
  });

  it('POST start với màn chưa in-review: 409 REVIEW_NOT_READY kèm frames', async () => {
    const res = await api(`/api/projects/${REF}/reviews/start`, { method: 'POST', body: { frames: ['S01'] } });
    expect(res.status).toBe(409);
    expect(res.json()).toMatchObject({ code: 'REVIEW_NOT_READY', frames: [{ frame: 'S01', status: 'approved' }] });
  });
});
