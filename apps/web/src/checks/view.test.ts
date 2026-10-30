import { describe, expect, it } from 'vitest';
import type { ProjectChecksResponse, ThemeChecksSummary, WaivedFinding } from '@studio/contract';
import { ChecksStore, mergeChecks } from './checks-store.js';
import { checkerErrors, countRows, findRow, frameRows, groupFrame, groupProject, latestRanAt, scopeState } from './view.js';

const finding = (rule: string, theme: string, severity: WaivedFinding['severity'] = 'block', extra: Partial<WaivedFinding> = {}): WaivedFinding => ({ rule, severity, theme, message: `Lỗi ${rule}`, waived: false, ...extra });

const ready = (findings: WaivedFinding[], ranAt = '2026-10-30T03:42:00.000Z'): ThemeChecksSummary => ({ version: 'v1', status: 'ready', counts: { block: 0, should: 0, hint: 0 }, findings, ranAt });
const pending: ThemeChecksSummary = { version: 'v2', status: 'pending', counts: { block: 0, should: 0, hint: 0 } };
const failed = (message: string): ThemeChecksSummary => ({ version: 'v2', status: 'error', counts: { block: 0, should: 0, hint: 0 }, error: { code: 'RENDER_TIMEOUT', file: 'f.html', message } });

const stateOf = (frames: Record<string, Record<string, ThemeChecksSummary>>, previous = new ChecksStore().state) => {
  const body: ProjectChecksResponse = {
    project: 'ws/p',
    themes: ['light', 'dark'],
    frames: Object.fromEntries(Object.entries(frames).map(([id, themes]) => [id, { version: 'v1', themes, counts: { block: 0, should: 0, hint: 0 } }])),
  };
  return mergeChecks(previous, body);
};

describe('scopeState', () => {
  const themes = ['light', 'dark'];
  it('có kết quả xong ở mọi theme là ready', () => {
    expect(scopeState([stateOf({ S07: { light: ready([]), dark: ready([]) } }).frames.S07], themes)).toBe('ready');
  });
  it('chạy lần đầu khi không theme nào có kết quả cũ', () => {
    expect(scopeState([stateOf({ S07: { light: pending, dark: pending } }).frames.S07], themes)).toBe('running-first');
  });
  it('đang chạy có kết quả cũ', () => {
    const first = stateOf({ S07: { light: ready([finding('C-A11Y-01', 'light')]), dark: ready([]) } });
    expect(scopeState([stateOf({ S07: { light: pending, dark: pending } }, first).frames.S07], themes)).toBe('running');
  });
  it('bộ kiểm lỗi', () => {
    expect(scopeState([stateOf({ S07: { light: failed('x'), dark: ready([]) } }).frames.S07], themes)).toBe('error');
  });
  it('đang chạy thắng bộ kiểm lỗi', () => {
    expect(scopeState([stateOf({ S07: { light: failed('x'), dark: pending } }).frames.S07], themes)).toBe('running-first');
  });
});

describe('checkerErrors', () => {
  it('gộp cùng mã và lý do, ghi các theme đã gặp', () => {
    const state = stateOf({ S07: { light: failed('quá 30 giây'), dark: failed('quá 30 giây') }, S09: { light: failed('hỏng'), dark: ready([]) } });
    const errors = checkerErrors([state.frames.S07, state.frames.S09], state.themes);
    expect(errors.map((item) => [item.error.message, item.themes])).toEqual([['quá 30 giây', ['light', 'dark']], ['hỏng', ['light']]]);
  });
});

describe('latestRanAt', () => {
  it('lấy lần kiểm xong gần nhất', () => {
    const state = stateOf({ S07: { light: ready([], '2026-10-30T03:00:00.000Z'), dark: ready([], '2026-10-30T04:00:00.000Z') } });
    expect(latestRanAt([state.frames.S07], state.themes)).toBe('2026-10-30T04:00:00.000Z');
    expect(latestRanAt([undefined], state.themes)).toBeNull();
  });
});

describe('frameRows và groupFrame', () => {
  const state = stateOf({
    S07: {
      light: ready([finding('C-A11Y-01', 'light'), finding('C-COPY-01', 'light', 'should'), finding('C-A11Y-04', 'light', 'block', { node: 'S07.sign', waived: true })]),
      dark: ready([finding('C-A11Y-01', 'dark'), finding('C-ICON-01', 'dark', 'hint'), finding('C-A11Y-04', 'dark', 'block', { node: 'S07.sign', waived: true })]),
    },
  });

  it('lấy lỗi mọi theme theo thứ tự theme của project', () => {
    const rows = frameRows('S07', state.frames.S07, state.themes, 'all');
    expect(rows.map((row) => `${row.finding.theme}:${row.finding.rule}`)).toEqual(['light:C-A11Y-01', 'light:C-COPY-01', 'light:C-A11Y-04', 'dark:C-A11Y-01', 'dark:C-ICON-01', 'dark:C-A11Y-04']);
  });

  it('lọc theo một theme', () => {
    expect(frameRows('S07', state.frames.S07, state.themes, 'dark').every((row) => row.finding.theme === 'dark')).toBe(true);
  });

  it('nhóm Chặn, Nên sửa, Gợi ý; miễn trừ tách riêng và mỗi (luật, node) một dòng', () => {
    const groups = groupFrame(frameRows('S07', state.frames.S07, state.themes, 'all'));
    expect(groups.block.map((row) => row.finding.theme)).toEqual(['light', 'dark']);
    expect(groups.should).toHaveLength(1);
    expect(groups.hint).toHaveLength(1);
    expect(groups.waived).toHaveLength(1);
  });

  it('khoá khác nhau theo theme và theo lần xuất hiện, dùng lại được để tìm dòng', () => {
    const twice = stateOf({ S07: { light: ready([finding('C-COPY-01', 'light', 'should', { node: 'S07.a' }), finding('C-COPY-01', 'light', 'should', { node: 'S07.a', message: 'khác' })]), dark: ready([]) } });
    const keys = frameRows('S07', twice.frames.S07, twice.themes, 'all').map((row) => row.key);
    expect(new Set(keys).size).toBe(2);
    expect(findRow(twice, 'S07', keys[1] as string)?.finding.message).toBe('khác');
    expect(findRow(twice, 'S07', 'S07|light|không-có|')).toBeNull();
  });
});

describe('groupProject', () => {
  it('mỗi mức chứa các frame có lỗi ở mức đó, theo thứ tự frame', () => {
    const state = stateOf({
      S06: { light: ready([]), dark: ready([]) },
      S07: { light: ready([finding('C-A11Y-01', 'light'), finding('C-COPY-01', 'light', 'should')]), dark: ready([finding('C-A11Y-01', 'dark')]) },
      S09: { light: ready([finding('C-TOUCH-01', 'light')]), dark: ready([]) },
    });
    const groups = groupProject(state, 'all');
    expect(groups.block.map((group) => [group.frame, group.rows.length])).toEqual([['S07', 2], ['S09', 1]]);
    expect(countRows(groups.block)).toBe(3);
    expect(groups.should.map((group) => group.frame)).toEqual(['S07']);
    expect(groups.hint).toEqual([]);
    expect(countRows(groupProject(state, 'dark').block)).toBe(1);
  });
});
