import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addWaiverToScreen } from '@studio/core';
import { REF, WS, FakeRenderer, cleanup, makeHome, readText, studio } from '../test/helpers.js';

let home: string;
let dir: string;
let fake: FakeRenderer;
beforeEach(async () => {
  ({ home, projectDir: dir } = await makeHome());
  fake = new FakeRenderer({ concurrency: 3 });
});
afterEach(() => cleanup(home));

const SCREEN = 'screens/S07/screen.json';
const status = (...argv: string[]) => studio(home, ['status', ...argv], () => fake);
const readScreen = async () => JSON.parse(await readText(dir, SCREEN)) as { status: string; waivers: unknown[]; updatedAt: string };

const CTA = { rule: 'C-A11Y-01', severity: 'block', node: 'S07.cta', message: 'Tương phản 2.1:1' } as const;

describe('AC28: studio status, server tắt (tự kiểm bằng cổng của core)', () => {
  it('còn lỗi Chặn chưa miễn trừ: mã 2, GATE_BLOCKED kèm counts theo theme và findings; screen.json không đổi', async () => {
    fake.findings = (request) => (request.frame === 'S07' ? [CTA] : request.frame === 'S07@het-gio' && request.theme === 'dark' ? [{ ...CTA, node: 'S07.timeout' }] : []);
    const before = await readText(dir, SCREEN);

    const result = await status(REF, 'S07', 'in-review', '--json');
    expect(result.code).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.err).toEqual({
      error: {
        code: 'GATE_BLOCKED',
        message: expect.stringContaining('lỗi Chặn chưa miễn trừ'),
        counts: { light: 1, dark: 2 },
        findings: [
          { frame: 'S07', rule: 'C-A11Y-01', theme: 'light', node: 'S07.cta', message: 'Tương phản 2.1:1' },
          { frame: 'S07', rule: 'C-A11Y-01', theme: 'dark', node: 'S07.cta', message: 'Tương phản 2.1:1' },
          { frame: 'S07@het-gio', rule: 'C-A11Y-01', theme: 'dark', node: 'S07.timeout', message: 'Tương phản 2.1:1' },
        ],
      },
    });
    expect(await readText(dir, SCREEN)).toBe(before);
  });

  it('thêm miễn trừ thì sang in-review: mã 0, screen.json ghi trạng thái mới', async () => {
    fake.findings = (request) => (request.frame === 'S07' ? [CTA] : []);
    expect((await status(REF, 'S07', 'in-review')).code).toBe(2);

    await addWaiverToScreen(dir, 'S07', { frame: 'S07', rule: 'C-A11Y-01', node: 'S07.cta', reason: 'Đã duyệt với designer' }, { kind: 'human', name: 'lead' });
    const result = await status(REF, 'S07', 'in-review', '--json');
    expect(result.code, result.stderr).toBe(0);
    expect(result.stderr).toBe('');
    const screen = await readScreen();
    expect(result.out).toEqual({ frame: 'S07', status: 'in-review', updatedAt: screen.updatedAt });
    expect(screen.status).toBe('in-review');
    expect(screen.waivers).toHaveLength(2);
  });

  it('cổng xét cả frame trạng thái và mọi theme của màn, không chỉ frame được gọi', async () => {
    fake.findings = (request) => (request.frame === 'S07@het-gio' && request.theme === 'dark' ? [CTA] : []);
    const result = await status(REF, 'S07@het-gio', 'in-review');
    expect(result.code).toBe(2);
    expect(result.err.error.counts).toEqual({ dark: 1 });
    expect(new Set(fake.calls.map((call) => `${call.frame}|${call.theme}`))).toEqual(new Set(['S07|light', 'S07|dark', 'S07@het-gio|light', 'S07@het-gio|dark']));
  });

  it('lỗi Nên sửa và Gợi ý không giữ cổng; sang trạng thái khác in-review không cần kiểm', async () => {
    fake.findings = () => [{ rule: 'C-COPY-02', severity: 'should', message: 'Viết hoa sai' }];
    expect((await status(REF, 'S07', 'in-review')).code).toBe(0);
    fake.calls.length = 0;
    const draft = await status(REF, 'S07', 'draft');
    expect(draft.code).toBe(0);
    expect(fake.calls).toEqual([]);
    expect((await readScreen()).status).toBe('draft');
  });

  it('frame không kiểm được giữ cổng lại (mã 2)', async () => {
    const { RenderError } = await import('@studio/renderer');
    fake.render = async () => {
      throw new RenderError('RENDER_TIMEOUT', 'screens/S07/index.html', 'Quá hạn');
    };
    const result = await status(REF, 'S07', 'in-review');
    expect(result.code).toBe(2);
    expect(result.err.error.findings[0]).toMatchObject({ frame: 'S07', rule: 'RENDER_TIMEOUT' });
    expect((await readScreen()).status).toBe('changes-requested');
  });
});

describe('AC21: studio status, mã thoát khác', () => {
  it('mã 4: approved bị cấm với CLI, screen.json không đổi, không kiểm gì', async () => {
    const before = await readText(dir, SCREEN);
    const result = await status(REF, 'S07', 'approved', '--json');
    expect(result.code).toBe(4);
    expect(result.stdout).toBe('');
    expect(result.err.error.code).toBe('STATUS_FORBIDDEN');
    expect(await readText(dir, SCREEN)).toBe(before);
    expect(fake.calls).toEqual([]);
  });

  it('mã 3: frame không có, project hoặc workspace không có', async () => {
    const frame = await status(REF, 'S99', 'draft');
    expect(frame.code).toBe(3);
    expect(frame.err.error.code).toBe('FRAME_NOT_FOUND');
    expect((await status(`${WS}/khong-co`, 'S07', 'draft')).code).toBe(3);
    expect((await status('khong-co/app', 'S07', 'draft')).code).toBe(3);
  });

  it('mã 1: thiếu đối số hoặc trạng thái không có trong danh sách', async () => {
    for (const argv of [[], [REF], [REF, 'S07'], [REF, 'S07', 'xong'], ['chi-co-workspace', 'S07', 'draft']]) {
      const result = await status(...argv);
      expect(result.code, argv.join(' ')).toBe(1);
      expect(result.err.error.code).toBe('USAGE');
    }
    expect((await readScreen()).status).toBe('changes-requested');
  });
});
