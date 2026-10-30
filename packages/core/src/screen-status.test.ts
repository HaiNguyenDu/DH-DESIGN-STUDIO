import { readFileSync } from 'node:fs';
import { appendFile, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Screen, ServerEvent } from '@studio/contract';
import { GateBlockedStudioError, StudioCore, StudioError, computeFrameVersion, readStatusLog, statusLogPath, type Actor } from './index.js';
import { FakeRenderer, PROJECT, WS, makeProject, sleep, type Fixture } from './testing/fake-renderer.js';

const human: Actor = { kind: 'human', name: 'Hải' };
const agent: Actor = { kind: 'agent', name: 'designer-theory' };
const readScreen = async (dir: string, code: string): Promise<Screen> => JSON.parse(await readFile(join(dir, 'screens', code, 'screen.json'), 'utf8'));
const writeScreen = (dir: string, code: string, screen: Screen) => writeFile(join(dir, 'screens', code, 'screen.json'), `${JSON.stringify(screen, null, 2)}\n`);

describe('E8: trạng thái màn, cổng chặn, miễn trừ', () => {
  let fixture: Fixture;
  let core: StudioCore;
  let renderer: FakeRenderer;
  let events: ServerEvent[];

  const waitFor = async (probe: () => boolean | Promise<boolean>, what: string): Promise<void> => {
    const deadline = Date.now() + 10_000;
    while (!(await probe())) {
      if (Date.now() > deadline) throw new Error(`Hết giờ chờ ${what}`);
      await sleep(25);
    }
  };
  const updated = () => events.filter((event) => event.event === 'project.updated').length;
  const quiet = async (): Promise<void> => {
    await sleep(350);
    await core.idle();
  };
  const codeOf = async (run: () => Promise<unknown>): Promise<string | undefined> => {
    try {
      await run();
    } catch (error) {
      return (error as StudioError).code;
    }
    return undefined;
  };
  const start = async (debounceMs: number): Promise<void> => {
    renderer = new FakeRenderer();
    // Vi phạm Chặn ở frame nào có chữ BAD trong file HTML của nó, theme nào chứa BAD-dark thì chỉ theme tối.
    renderer.findings = (request) => {
      const html = readFileSync(request.file, 'utf8');
      if (html.includes('BAD-dark')) return request.theme === 'dark' ? [{ rule: 'C-A11Y-01', severity: 'block', node: 'S07.title', message: 'Tương phản thấp ở theme tối' }] : [];
      return html.includes('BAD') ? [{ rule: 'C-COPY-05', severity: 'block', message: 'Chữ giữ chỗ' }] : [];
    };
    events = [];
    core = new StudioCore({ home: fixture.home, renderer, debounceMs });
    core.on((event) => events.push(event));
    await core.start();
    await core.idle();
    await sleep(250);
    await core.idle();
  };

  beforeEach(async () => {
    fixture = await makeProject();
  });

  afterEach(async () => {
    await core?.stop();
    await rm(fixture.home, { recursive: true, force: true });
  });

  describe('cổng chặn khi sang in-review (AC18)', () => {
    beforeEach(() => start(40), 30_000);

    it('không còn lỗi Chặn: sang in-review, ghi screen.json và phát project.updated', async () => {
      const before = updated();
      const screen = await core.setScreenStatus(WS, PROJECT, 'S07', 'in-review', human);
      expect(screen.status).toBe('in-review');
      expect((await readScreen(fixture.dir, 'S07')).status).toBe('in-review');
      expect(updated()).toBe(before + 1);
      await quiet();
      expect(updated()).toBe(before + 1);
    });

    it('lỗi Chặn ở frame trạng thái giữ cổng: GATE_BLOCKED liệt kê vi phạm, screen.json không đổi', async () => {
      await appendFile(join(fixture.dir, 'screens/S07/het-gio.html'), '<!-- BAD -->');
      let error: unknown;
      try {
        await core.setScreenStatus(WS, PROJECT, 'S07', 'in-review', human);
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(GateBlockedStudioError);
      expect((error as GateBlockedStudioError).code).toBe('GATE_BLOCKED');
      const blocking = (error as GateBlockedStudioError).blocking;
      expect(blocking.map((item) => `${item.frame}|${item.theme}|${item.rule}`).sort()).toEqual(['S07@het-gio|dark|C-COPY-05', 'S07@het-gio|light|C-COPY-05']);
      expect((await readScreen(fixture.dir, 'S07')).status).toBe('changes-requested');
    });

    it('frame thiếu file không kiểm được: giữ cổng với mã FILE_MISSING, GET checks báo error', async () => {
      await rm(join(fixture.dir, 'screens/S07/het-gio.html'));
      const error = (await core.setScreenStatus(WS, PROJECT, 'S07', 'in-review', human).catch((caught: unknown) => caught)) as GateBlockedStudioError;
      expect(error.blocking.map((item) => `${item.frame}|${item.theme}|${item.rule}`)).toEqual(['S07@het-gio|light|FILE_MISSING', 'S07@het-gio|dark|FILE_MISSING']);
      const response = await core.getFrameChecks(WS, PROJECT, 'S07@het-gio');
      expect(response).toMatchObject({ status: 'error', error: { code: 'FILE_MISSING', file: 'screens/S07/het-gio.html' } });
    });

    it('lỗi Chặn chỉ ở theme tối cũng giữ cổng (mọi theme)', async () => {
      await appendFile(join(fixture.dir, 'screens/S07/index.html'), '<!-- BAD-dark -->');
      const error = (await core.setScreenStatus(WS, PROJECT, 'S07', 'in-review', human).catch((caught: unknown) => caught)) as GateBlockedStudioError;
      expect(error.blocking.map((item) => `${item.frame}|${item.theme}`)).toEqual(['S07|dark']);
    });

    it('chưa có kết quả cho phiên bản hiện tại thì kiểm trước rồi mới quyết', async () => {
      await core.stop();
      // Watcher chậm (debounce dài): cổng không được tin kết quả của phiên bản cũ.
      await start(60_000);
      const before = renderer.callsFor('S07').length;
      await appendFile(join(fixture.dir, 'screens/S07/index.html'), '<!-- BAD -->');
      expect(await codeOf(() => core.setScreenStatus(WS, PROJECT, 'S07', 'in-review', human))).toBe('GATE_BLOCKED');
      const calls = renderer.callsFor('S07');
      expect(calls.length).toBe(before + 2);
      expect(calls.at(-1)?.version).toBe(await computeFrameVersion(fixture.dir, { id: 'S07', kind: 'screen', name: '', file: 'screens/S07/index.html', screen: 'S07', device: 'android-medium', order: 0 }));
    }, 30_000);

    it('miễn trừ khớp (luật, frame, node) mở cổng, không cần render lại', async () => {
      await appendFile(join(fixture.dir, 'screens/S07/het-gio.html'), '<!-- BAD -->');
      expect(await codeOf(() => core.setScreenStatus(WS, PROJECT, 'S07', 'in-review', human))).toBe('GATE_BLOCKED');
      const calls = renderer.requests.length;
      // Vi phạm không có node: khớp node gốc `S07` của frame.
      await core.addWaiver(WS, PROJECT, 'S07@het-gio', { rule: 'C-COPY-05', node: 'S07', reason: 'Chữ giữ chỗ có chủ đích' }, human);
      expect((await core.setScreenStatus(WS, PROJECT, 'S07@het-gio', 'in-review', human)).status).toBe('in-review');
      expect(renderer.requests.length).toBe(calls);
    });

    it('approved chỉ do human: agent bị STATUS_FORBIDDEN và screen.json không đổi', async () => {
      expect(await codeOf(() => core.setScreenStatus(WS, PROJECT, 'S07', 'approved', agent))).toBe('STATUS_FORBIDDEN');
      expect((await readScreen(fixture.dir, 'S07')).status).toBe('changes-requested');
      expect((await core.setScreenStatus(WS, PROJECT, 'S07', 'approved', human)).status).toBe('approved');
    });

    it('frame không có trong project: FRAME_NOT_FOUND', async () => {
      expect(await codeOf(() => core.setScreenStatus(WS, PROJECT, 'S99', 'in-review', human))).toBe('FRAME_NOT_FOUND');
    });
  });

  describe('miễn trừ', () => {
    beforeEach(() => start(40), 30_000);

    it('reason rỗng hoặc chỉ khoảng trắng: REASON_REQUIRED và screen.json không đổi', async () => {
      const before = await readFile(join(fixture.dir, 'screens/S07/screen.json'), 'utf8');
      for (const reason of ['', '   ']) {
        expect(await codeOf(() => core.addWaiver(WS, PROJECT, 'S07', { rule: 'C-COPY-03', node: 'S07', reason }, human))).toBe('REASON_REQUIRED');
      }
      expect(await readFile(join(fixture.dir, 'screens/S07/screen.json'), 'utf8')).toBe(before);
    });

    it('ghi by, at và phát project.updated; cùng (luật, frame, node) thì thay bản cũ', async () => {
      const before = updated();
      const waiver = await core.addWaiver(WS, PROJECT, 'S07', { rule: 'C-COPY-03', node: 'S07', reason: 'Lần một' }, human);
      expect(waiver).toMatchObject({ rule: 'C-COPY-03', frame: 'S07', node: 'S07', reason: 'Lần một', by: 'Hải' });
      await core.addWaiver(WS, PROJECT, 'S07', { rule: 'C-COPY-03', node: 'S07', reason: 'Lần hai' }, human);
      const waivers = (await readScreen(fixture.dir, 'S07')).waivers.filter((item) => item.rule === 'C-COPY-03');
      expect(waivers.map((item) => item.reason)).toEqual(['Lần hai']);
      expect(updated()).toBe(before + 2);
    });

    it('ghi đồng thời nhiều miễn trừ và đổi trạng thái không mất bản ghi nào', async () => {
      const nodes = ['S07.a', 'S07.b', 'S07.c', 'S07.d', 'S07.e'];
      await Promise.all([
        ...nodes.map((node) => core.addWaiver(WS, PROJECT, 'S07', { rule: 'C-COPY-03', node, reason: `Lý do ${node}` }, human)),
        core.setScreenStatus(WS, PROJECT, 'S07', 'draft', human),
      ]);
      const screen = await readScreen(fixture.dir, 'S07');
      expect(screen.status).toBe('draft');
      expect(screen.waivers.filter((item) => item.rule === 'C-COPY-03').map((item) => item.node).sort()).toEqual(nodes);
      expect(screen.waivers.some((item) => item.rule === 'C-TOK-04')).toBe(true);
    });

    it('ProjectSummary.blockingErrors: tổng Chặn chưa miễn trừ ở mọi theme', async () => {
      const blocking = () => core.listProjects(WS).find((project) => project.slug === PROJECT)?.blockingErrors;
      expect(blocking()).toBe(0);
      // S07 index: 1 lỗi ở theme tối (C-A11Y-01, node S07.title). het-gio: 1 lỗi ở mỗi theme (C-COPY-05, không node).
      await appendFile(join(fixture.dir, 'screens/S07/index.html'), '<!-- BAD-dark -->');
      await appendFile(join(fixture.dir, 'screens/S07/het-gio.html'), '<!-- BAD -->');
      await waitFor(() => blocking() === 3, 'blockingErrors = 3');

      await core.addWaiver(WS, PROJECT, 'S07', { rule: 'C-A11Y-01', node: 'S07.title', reason: 'Đã duyệt' }, human);
      expect(blocking()).toBe(2);
      await core.addWaiver(WS, PROJECT, 'S07@het-gio', { rule: 'C-COPY-05', node: 'S07', reason: 'Đã duyệt' }, human);
      expect(blocking()).toBe(0);
    });
  });

  describe('approved → in-review khi file của frame đổi (AC19)', () => {
    beforeEach(() => start(40), 30_000);

    const approved = async (code: string): Promise<void> => {
      expect((await readScreen(fixture.dir, code)).status).toBe('approved');
    };
    const revertedBy = async (change: () => Promise<void>): Promise<void> => {
      await approved('S01');
      const before = updated();
      const oldUpdatedAt = (await readScreen(fixture.dir, 'S01')).updatedAt;
      await change();
      await waitFor(() => updated() > before, 'project.updated');
      await quiet();

      const screen = await readScreen(fixture.dir, 'S01');
      expect(screen.status).toBe('in-review');
      expect(screen.updatedAt > oldUpdatedAt).toBe(true);
      const version = await computeFrameVersion(fixture.dir, { id: 'S01', kind: 'screen', name: '', file: 'screens/S01/index.html', screen: 'S01', device: 'android-medium', order: 0 });
      const log = await readStatusLog(fixture.dir);
      expect(log).toEqual([{ at: expect.any(String), screen: 'S01', from: 'approved', to: 'in-review', reason: 'file-changed', version }]);
      expect(Object.keys(log[0] as object)).toEqual(['at', 'screen', 'from', 'to', 'reason', 'version']);
      expect(updated()).toBe(before + 1);
    };

    it('sửa file HTML của frame', () => revertedBy(() => appendFile(join(fixture.dir, 'screens/S01/index.html'), '<!-- sửa -->')));
    it('thêm screen.css của màn', () => revertedBy(() => writeFile(join(fixture.dir, 'screens/S01/screen.css'), '.x { gap: var(--space-2); }')));
    it('sửa file system/ mà frame tham chiếu', () => revertedBy(() => appendFile(join(fixture.dir, 'system/components.css'), '\n/* sửa */')));
    it('sửa tokens/', () => revertedBy(() => appendFile(join(fixture.dir, 'tokens/tokens.json'), '\n')));

    it('sửa frame trạng thái của màn approved cũng về in-review', async () => {
      await core.setScreenStatus(WS, PROJECT, 'S07', 'approved', human);
      const before = updated();
      await appendFile(join(fixture.dir, 'screens/S07/het-gio.html'), '<!-- sửa -->');
      await waitFor(() => updated() > before, 'project.updated');
      await quiet();
      expect((await readScreen(fixture.dir, 'S07')).status).toBe('in-review');
      expect((await readStatusLog(fixture.dir)).map((entry) => entry.screen)).toEqual(['S07']);
    });

    it('chỉ sửa screen.json (status, waivers) thì không kích hoạt', async () => {
      await approved('S01');
      const screen = await readScreen(fixture.dir, 'S01');
      await writeScreen(fixture.dir, 'S01', { ...screen, waivers: [{ rule: 'C-COPY-03', frame: 'S01', node: 'S01', reason: 'Có chủ đích', by: 'lead', at: '2026-10-30T10:00:00+07:00' }] });
      await quiet();
      await core.addWaiver(WS, PROJECT, 'S01', { rule: 'C-COPY-04', node: 'S01', reason: 'Tên riêng' }, human);
      await quiet();

      expect((await readScreen(fixture.dir, 'S01')).status).toBe('approved');
      await expect(readStatusLog(fixture.dir)).resolves.toEqual([]);
      await expect(readFile(statusLogPath(fixture.dir), 'utf8')).rejects.toThrow();
    });

    it('màn không approved không bị đổi và không ghi log', async () => {
      const before = (await readScreen(fixture.dir, 'S07')).status;
      await appendFile(join(fixture.dir, 'screens/S07/index.html'), '<!-- sửa -->');
      await quiet();
      expect((await readScreen(fixture.dir, 'S07')).status).toBe(before);
      await expect(readStatusLog(fixture.dir)).resolves.toEqual([]);
    });

    it('chỉ sửa một màn: màn approved khác không bị đổi', async () => {
      await core.setScreenStatus(WS, PROJECT, 'S07', 'approved', human);
      await appendFile(join(fixture.dir, 'screens/S01/index.html'), '<!-- sửa -->');
      await quiet();
      expect((await readScreen(fixture.dir, 'S01')).status).toBe('in-review');
      expect((await readScreen(fixture.dir, 'S07')).status).toBe('approved');
    });
  });
});
