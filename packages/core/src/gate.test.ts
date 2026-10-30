import { describe, expect, it } from 'vitest';
import type { CheckFinding, FrameChecks, Screen } from '@studio/contract';
import { findWaiver, gateReview, rootNodeOf, type ChecksOutcome } from './gate.js';

type Waiver = Screen['waivers'][number];

const waiver = (patch: Partial<Waiver> = {}): Waiver => ({
  rule: 'C-TOK-04',
  frame: 'S07',
  node: 'S07.timer',
  reason: 'Đồng hồ cần cỡ số riêng',
  by: 'lead',
  at: '2026-10-30T10:00:00+07:00',
  ...patch,
});

const finding = (patch: Partial<CheckFinding> = {}): CheckFinding => ({
  rule: 'C-TOK-04',
  severity: 'block',
  theme: 'light',
  node: 'S07.timer',
  message: 'Cỡ chữ 28 không thuộc thang',
  ...patch,
});

const checks = (frame: string, theme: 'light' | 'dark', findings: CheckFinding[]): FrameChecks => ({
  schemaVersion: 1,
  frame,
  version: 'aaaaaaaaaaaa',
  theme,
  ranAt: '2026-10-30T03:00:00.000Z',
  findings: findings.map((item) => ({ ...item, theme })),
  counts: { block: 0, should: 0, hint: 0 },
});

type Table = Record<string, CheckFinding[] | { error: string }>;

/** Ghi lại các cặp (frame, theme) đã được hỏi. `table` khoá theo `frame|theme`; thiếu thì không có vi phạm. */
const loader = (table: Table) => {
  const asked: string[] = [];
  const load = async (frame: string, theme: 'light' | 'dark'): Promise<ChecksOutcome> => {
    asked.push(`${frame}|${theme}`);
    const entry = table[`${frame}|${theme}`] ?? [];
    if ('error' in entry) return { status: 'error', error: { code: 'RENDER_FAILED', file: `${frame}.html`, message: entry.error } };
    return { status: 'ready', checks: checks(frame, theme, entry) };
  };
  return { load, asked };
};

const FRAMES = ['S07', 'S07@het-gio'];
const THEMES = ['light', 'dark'] as const;

describe('AC18: gateReview', () => {
  it('xét mọi frame của màn (index và trạng thái) ở mọi theme', async () => {
    const { load, asked } = loader({});
    const result = await gateReview({ frames: FRAMES, themes: THEMES, waivers: [], load });
    expect(result).toEqual({ ok: true, blocking: [] });
    expect([...asked].sort()).toEqual(['S07@het-gio|dark', 'S07@het-gio|light', 'S07|dark', 'S07|light']);
  });

  it('một lỗi Chặn ở frame trạng thái, theme tối, giữ cổng lại và chỉ rõ frame, theme, node', async () => {
    const { load } = loader({ 'S07@het-gio|dark': [finding({ rule: 'C-A11Y-01', node: 'S07.title', message: 'Tương phản 2.1:1' })] });
    const result = await gateReview({ frames: FRAMES, themes: THEMES, waivers: [], load });
    expect(result.ok).toBe(false);
    expect(result.blocking).toEqual([{ frame: 'S07@het-gio', rule: 'C-A11Y-01', theme: 'dark', node: 'S07.title', message: 'Tương phản 2.1:1' }]);
  });

  it('Nên sửa và Gợi ý không giữ cổng', async () => {
    const { load } = loader({ 'S07|light': [finding({ severity: 'should' }), finding({ severity: 'hint', rule: 'C-LAYOUT-02' })] });
    expect((await gateReview({ frames: FRAMES, themes: THEMES, waivers: [], load })).ok).toBe(true);
  });

  it('miễn trừ khớp (luật, frame, node) thì qua cổng', async () => {
    const { load } = loader({ 'S07|light': [finding()] });
    expect((await gateReview({ frames: FRAMES, themes: THEMES, waivers: [waiver()], load })).ok).toBe(true);
  });

  it.each([
    ['sai luật', { rule: 'C-TOK-05' }],
    ['sai frame', { frame: 'S07@het-gio' }],
    ['sai node', { node: 'S07.title' }],
  ])('miễn trừ %s không có tác dụng', async (_name, patch) => {
    const { load } = loader({ 'S07|light': [finding()] });
    const result = await gateReview({ frames: FRAMES, themes: THEMES, waivers: [waiver(patch)], load });
    expect(result.ok).toBe(false);
    expect(result.blocking).toHaveLength(1);
  });

  it('một miễn trừ áp cho mọi theme', async () => {
    const { load } = loader({ 'S07|light': [finding()], 'S07|dark': [finding({ rule: 'C-TOK-04' })] });
    expect((await gateReview({ frames: FRAMES, themes: THEMES, waivers: [waiver()], load })).ok).toBe(true);
  });

  it('vi phạm không có node khớp node gốc của frame (S07), kể cả ở frame trạng thái', async () => {
    const noNode = finding({ rule: 'C-COPY-03', node: undefined });
    const { load } = loader({ 'S07|light': [noNode], 'S07@het-gio|light': [noNode] });
    const root = (frame: string) => waiver({ rule: 'C-COPY-03', frame, node: 'S07' });
    expect((await gateReview({ frames: FRAMES, themes: THEMES, waivers: [root('S07')], load })).blocking.map((item) => item.frame)).toEqual(['S07@het-gio']);
    expect((await gateReview({ frames: FRAMES, themes: THEMES, waivers: [root('S07'), root('S07@het-gio')], load })).ok).toBe(true);
  });

  it('frame không kiểm được giữ cổng lại với mã lỗi render', async () => {
    const { load } = loader({ 'S07|light': { error: 'Chromium chết' } });
    const result = await gateReview({ frames: FRAMES, themes: THEMES, waivers: [], load });
    expect(result.ok).toBe(false);
    expect(result.blocking).toEqual([{ frame: 'S07', rule: 'RENDER_FAILED', theme: 'light', message: 'Chromium chết' }]);
  });
});

describe('node gốc và khớp miễn trừ', () => {
  it('node gốc: mã màn cho frame màn hình và trạng thái, mã frame cho Design System', () => {
    expect(rootNodeOf('S07')).toBe('S07');
    expect(rootNodeOf('S07@het-gio')).toBe('S07');
    expect(rootNodeOf('DS-colors')).toBe('DS-colors');
  });

  it('findWaiver trả đúng bản ghi khớp', () => {
    const waivers = [waiver({ node: 'S07.other' }), waiver()];
    expect(findWaiver(waivers, 'S07', { rule: 'C-TOK-04', node: 'S07.timer' })).toBe(waivers[1]);
    expect(findWaiver(waivers, 'S07', { rule: 'C-TOK-04', node: 'S07.nope' })).toBeUndefined();
  });
});
