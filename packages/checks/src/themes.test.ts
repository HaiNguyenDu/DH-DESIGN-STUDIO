import { join } from 'node:path';
import type { CheckFinding } from '@studio/contract';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { rules } from './registry.js';
import { closeSampleBrowser, FIXTURES_DIR, renderSample } from './testing/render-sample.js';
import type { ThemeName } from './types.js';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });
afterAll(closeSampleBrowser);

const sample = (rule: string, name: string) => join(FIXTURES_DIR, rule, name);

/** Chạy một mẫu ở mọi theme của project rồi gộp finding, như renderer làm cho mỗi cặp (phiên bản, theme). */
async function runAllThemes(dir: string, themes: readonly ThemeName[] = ['light', 'dark']): Promise<Record<ThemeName, CheckFinding[]> & { merged: CheckFinding[] }> {
  const result: Record<string, CheckFinding[]> = { light: [], dark: [] };
  for (const theme of themes) result[theme] = (await renderSample(dir, 'android-medium', { theme })).findings;
  return { ...result, merged: themes.flatMap((theme) => result[theme] ?? []) } as Record<ThemeName, CheckFinding[]> & { merged: CheckFinding[] };
}

describe('luật chạy mọi theme (AC6)', () => {
  it('chỉ C-A11Y-01, C-A11Y-02, C-TOK-01 và C-TOK-07 phụ thuộc màu', () => {
    expect(rules.filter((rule) => rule.colorDependent).map((rule) => rule.id)).toEqual(['C-A11Y-01', 'C-A11Y-02', 'C-TOK-01', 'C-TOK-07']);
  });

  it('frame đạt ở light nhưng không đạt ở dark: chỉ có finding C-A11Y-01 theme dark', async () => {
    const run = await runAllThemes(sample('C-A11Y-01', 'theme-dark-only'));
    expect(run.light).toEqual([]);
    expect(run.merged.map((finding) => [finding.rule, finding.theme, finding.node])).toEqual([['C-A11Y-01', 'dark', 'S01.intro']]);
    expect(run.dark[0]?.measured).toMatchObject({ method: 'computed' });
  });

  it('vi phạm không phụ thuộc màu (C-COPY-02) chỉ xuất hiện một lần khi gộp hai theme', async () => {
    const run = await runAllThemes(sample('C-COPY-02', 'fail'));
    const copy = (findings: CheckFinding[]) => findings.filter((finding) => finding.rule === 'C-COPY-02');
    expect(copy(run.light)).toHaveLength(1);
    expect(copy(run.dark)).toHaveLength(0);
    expect(copy(run.merged)).toHaveLength(1);
    expect(copy(run.merged)[0]?.theme).toBe('light');
  });

  it('mọi finding của theme thứ hai thuộc luật phụ thuộc màu và mang theme dark', async () => {
    // Chữ #000000 trên nền tối: vi phạm cả token, #000000 và tương phản.
    const dark = (await renderSample(sample('C-TOK-07', 'fail'), 'android-medium', { theme: 'dark' })).findings;
    expect(dark.map((finding) => finding.rule).sort()).toEqual(['C-A11Y-01', 'C-TOK-01', 'C-TOK-07']);
    expect(dark.every((finding) => finding.theme === 'dark')).toBe(true);
  });

  it('C-TOK-01 so với token của theme đang chạy', async () => {
    const light = await renderSample(sample('C-TOK-01', 'fail'), 'android-medium');
    const dark = await renderSample(sample('C-TOK-01', 'fail'), 'android-medium', { theme: 'dark' });
    expect(light.findings.filter((finding) => finding.rule === 'C-TOK-01').map((finding) => finding.theme)).toEqual(['light', 'light']);
    expect(dark.findings.filter((finding) => finding.rule === 'C-TOK-01').map((finding) => finding.theme)).toEqual(['dark', 'dark']);
  });

  it('project mẫu nền không có finding nào ở cả hai theme', async () => {
    const run = await runAllThemes(sample('C-COPY-08', 'pass'));
    expect(run.merged).toEqual([]);
  });
});

describe('đo tương phản', () => {
  const only = async (rule: string, name: string, id = rule) => (await renderSample(sample(rule, name), 'android-medium')).findings.filter((finding) => finding.rule === id);

  it('chữ trên ảnh: lấy mẫu ảnh đã ẩn chữ, thấy dải sáng mà nền phẳng của tổ tiên không thấy', async () => {
    const [finding, ...rest] = await only('C-A11Y-01', 'fail-image');
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({ node: 'S01.heroTitle', measured: { method: 'pixels', background: '2 màu nền' }, expected: 'tương phản ≥ 3:1 (chữ lớn)' });
    expect((finding?.measured as { ratio: number }).ratio).toBeLessThan(3);
  });

  it('chữ trên ảnh tối đều đạt, vẫn đo bằng ảnh', async () => {
    expect(await only('C-A11Y-01', 'pass-image')).toEqual([]);
  });

  it('chữ trên nền phẳng tính từ computed style, ngưỡng 4.5 cho chữ thường', async () => {
    const [finding] = await only('C-A11Y-01', 'fail');
    expect(finding).toMatchObject({ node: 'S01.intro', measured: { method: 'computed', background: '#F6F4F0' }, expected: 'tương phản ≥ 4.5:1' });
  });

  it('chữ lớn chỉ cần 3:1', async () => {
    expect(await only('C-A11Y-01', 'pass-large')).toEqual([]);
  });

  it('viền control lấy mẫu vòng ngoài, icon theo ngưỡng 3:1', async () => {
    const [border] = await only('C-A11Y-02', 'fail-border');
    expect(border).toMatchObject({ node: 'S01.field', measured: { edge: 'viền', method: 'pixels' } });
    const [icon] = await only('C-A11Y-02', 'fail-icon');
    expect(icon).toMatchObject({ node: 'S01.close', expected: 'tương phản icon ≥ 3:1' });
  });

  it('ô bấm nhỏ nhất theo thiết bị: 44 pt đạt trên iOS, không đạt trên Android', async () => {
    const dir = sample('C-A11Y-03', 'device-44');
    const ios = await renderSample(dir, 'ios-standard');
    const android = await renderSample(dir, 'android-medium');
    expect(ios.findings.filter((finding) => finding.rule === 'C-A11Y-03')).toEqual([]);
    expect(android.findings.filter((finding) => finding.rule === 'C-A11Y-03')).toMatchObject([{ node: 'S01.close', measured: { width: 44, height: 44 }, expected: 'ô bấm ≥ 48 × 48' }]);
  });
});
