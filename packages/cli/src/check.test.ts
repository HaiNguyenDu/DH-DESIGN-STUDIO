import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CheckFindingSchema } from '@studio/contract';
import { RenderError } from '@studio/renderer';
import { FRAME_COUNT, REF, WS, FakeRenderer, cleanup, makeHome, studio } from '../test/helpers.js';

let home: string;
let fake: FakeRenderer;
beforeEach(async () => {
  ({ home } = await makeHome());
  fake = new FakeRenderer({ concurrency: 3 });
});
afterEach(() => cleanup(home));

const check = (...argv: string[]) => studio(home, ['check', ...argv], () => fake);
const framesOf = (calls: typeof fake.calls) => [...new Set(calls.map((call) => call.frame))].sort();

const BLOCK = { rule: 'C-A11Y-01', severity: 'block', node: 'S07.cta', measured: { ratio: 2.1 }, expected: '≥ 4.5:1', fix: 'Dùng màu đậm hơn', message: 'Tương phản 2.1:1' } as const;

describe('AC22: studio check, server tắt (renderer cục bộ)', () => {
  it('mặc định kiểm mọi frame ở mọi theme; sạch thì mã 0 và counts 0', async () => {
    const result = await check(REF, '--json');
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.out).toEqual({ project: REF, findings: [], counts: { block: 0, should: 0, hint: 0 } });
    expect(fake.calls).toHaveLength(FRAME_COUNT * 2);
    expect(new Set(fake.calls.map((call) => call.theme))).toEqual(new Set(['light', 'dark']));
    // Theme đầu chạy đủ luật, theme sau chỉ luật phụ thuộc màu (như server).
    expect(fake.calls.filter((call) => call.theme === 'light').every((call) => !call.colorOnly)).toBe(true);
    expect(fake.calls.filter((call) => call.theme === 'dark').every((call) => call.colorOnly)).toBe(true);
  });

  it('--frame S07 chỉ kiểm frame đó; --theme dark chỉ kiểm theme đó; S07@het-gio là một frame riêng', async () => {
    await check(REF, '--frame', 'S07');
    expect(framesOf(fake.calls)).toEqual(['S07']);
    expect(fake.calls).toHaveLength(2);

    fake.calls.length = 0;
    const dark = await check(REF, '--frame', 'S07', '--theme', 'dark');
    expect(dark.code).toBe(0);
    expect(fake.calls.map((call) => [call.frame, call.theme])).toEqual([['S07', 'dark']]);

    fake.calls.length = 0;
    await check(REF, '--frame', 'S07@het-gio');
    expect(framesOf(fake.calls)).toEqual(['S07@het-gio']);
  });

  it('mã 2 khi còn lỗi Chặn chưa miễn trừ: stdout đủ trường, stderr nêu counts', async () => {
    fake.findings = (request) => (request.frame === 'S07' ? [BLOCK, { rule: 'C-COPY-02', severity: 'should', message: 'Viết hoa sai' }] : []);
    const result = await check(REF, '--frame', 'S07', '--json');
    expect(result.code).toBe(2);
    expect(result.out.project).toBe(REF);
    expect(result.out.counts).toEqual({ block: 2, should: 2, hint: 0 });
    expect(result.out.findings).toHaveLength(4);
    const blockLight = result.out.findings.find((finding: { rule: string; theme: string }) => finding.rule === 'C-A11Y-01' && finding.theme === 'light');
    expect(blockLight).toEqual({ frame: 'S07', theme: 'light', waived: false, ...BLOCK });
    for (const finding of result.out.findings) {
      expect(CheckFindingSchema.safeParse(Object.fromEntries(Object.entries(finding).filter(([key]) => key !== 'frame' && key !== 'waived'))).success).toBe(true);
      expect(typeof finding.waived).toBe('boolean');
    }
    expect(result.err).toEqual({ error: { code: 'CHECK_BLOCKED', message: expect.stringContaining('2 lỗi Chặn'), counts: { block: 2, should: 2, hint: 0 } } });
  });

  it('lỗi Chặn đã miễn trừ không tính vào counts và mã thoát là 0', async () => {
    // S07 đã có miễn trừ (C-TOK-04, S07.timer) trong screen.json.
    fake.findings = (request) => (request.frame === 'S07' ? [{ rule: 'C-TOK-04', severity: 'block', node: 'S07.timer', message: 'Cỡ chữ ngoài thang' }] : []);
    const result = await check(REF, '--frame', 'S07', '--json');
    expect(result.code).toBe(0);
    expect(result.out.counts).toEqual({ block: 0, should: 0, hint: 0 });
    expect(result.out.findings.map((finding: { waived: boolean; waiver?: { by: string } }) => [finding.waived, finding.waiver?.by])).toEqual([[true, 'lead'], [true, 'lead']]);
    expect(result.stderr).toBe('');
  });

  it('chỉ có Nên sửa và Gợi ý thì mã 0', async () => {
    fake.findings = () => [{ rule: 'C-COPY-02', severity: 'should', message: 'Viết hoa sai' }, { rule: 'C-LAYOUT-03', severity: 'hint', message: 'Gợi ý' }];
    const result = await check(REF, '--frame', 'S07', '--theme', 'light', '--json');
    expect(result.code).toBe(0);
    expect(result.out.counts).toEqual({ block: 0, should: 1, hint: 1 });
  });

  it('frame không render được: ghi vào errors và mã 2, vì chưa biết có lỗi Chặn hay không', async () => {
    fake.render = async () => {
      throw new RenderError('RENDER_SCRIPT_ERROR', 'screens/S07/index.html', 'Script lỗi');
    };
    const result = await check(REF, '--frame', 'S07', '--theme', 'light', '--json');
    expect(result.code).toBe(2);
    expect(result.out.findings).toEqual([]);
    expect(result.out.errors).toEqual([{ frame: 'S07', theme: 'light', code: 'RENDER_SCRIPT_ERROR', file: 'screens/S07/index.html', message: 'Script lỗi' }]);
    expect(result.err.error.code).toBe('CHECK_BLOCKED');
  });

  it('mã 3: frame không có trong project; project hoặc workspace không có', async () => {
    const frame = await check(REF, '--frame', 'S99', '--json');
    expect(frame.code).toBe(3);
    expect(frame.stdout).toBe('');
    expect(frame.err.error.code).toBe('FRAME_NOT_FOUND');
    expect((await check(`${WS}/khong-co`, '--json')).code).toBe(3);
    expect((await check('khong-co/app', '--json')).code).toBe(3);
    expect(fake.calls).toEqual([]);
  });

  it('mã 4: theme không thuộc project', async () => {
    const result = await check(REF, '--theme', 'sepia', '--json');
    expect(result.code).toBe(4);
    expect(result.stdout).toBe('');
    expect(result.err.error.code).toBe('INVALID_THEME');
    expect(fake.calls).toEqual([]);
  });

  it('mã 1: thiếu tham chiếu, tham chiếu sai, thiếu giá trị của --frame, tuỳ chọn lạ', async () => {
    for (const argv of [[], ['chi-co-workspace'], [REF, '--frame'], [REF, '--khong-co']]) {
      const result = await check(...argv);
      expect(result.code, argv.join(' ')).toBe(1);
      expect(result.err.error.code).toBe('USAGE');
    }
    expect(fake.calls).toEqual([]);
  });
});
