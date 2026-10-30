import { join } from 'node:path';
import { FrameChecksSchema } from '@studio/contract';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { rules } from './registry.js';
import { closeSampleBrowser, FIXTURES_DIR, renderSample } from './testing/render-sample.js';
import type { CheckContext, CheckRule } from './types.js';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });
afterAll(closeSampleBrowser);

const sample = (rule: string, kind: string) => join(FIXTURES_DIR, rule, kind);

const probe = (id: string, colorDependent: boolean): CheckRule => ({
  id,
  severity: 'should',
  colorDependent,
  run: async (_page, ctx) => [{ rect: ctx.frameRect, measured: ctx.theme, expected: 'x', message: `${id} chạy`, fix: 'sửa' }],
});

describe('runChecks', () => {
  const probes = [probe('C-TOK-01', true), probe('C-COPY-03', false)];

  it('theme đầu chạy mọi luật, finding mang theme và mức của luật', async () => {
    const checks = await renderSample(sample('C-COPY-01', 'pass'), 'android-medium', { rules: probes });
    expect(checks.theme).toBe('light');
    expect(checks.findings.map((finding) => [finding.rule, finding.severity, finding.theme])).toEqual([
      ['C-TOK-01', 'should', 'light'],
      ['C-COPY-03', 'should', 'light'],
    ]);
    expect(checks.counts).toEqual({ block: 0, should: 2, hint: 0 });
  });

  it('theme không đầu chỉ chạy luật phụ thuộc màu', async () => {
    const checks = await renderSample(sample('C-COPY-01', 'pass'), 'android-medium', { theme: 'dark', rules: probes });
    expect(checks.theme).toBe('dark');
    expect(checks.findings.map((finding) => [finding.rule, finding.theme])).toEqual([['C-TOK-01', 'dark']]);
  });

  it('luật không phụ thuộc màu của registry không chạy ở theme thứ hai', async () => {
    const light = await renderSample(sample('C-COPY-01', 'fail'), 'android-medium');
    const dark = await renderSample(sample('C-COPY-01', 'fail'), 'android-medium', { theme: 'dark' });
    expect(light.findings.length).toBeGreaterThan(0);
    expect(dark.findings.filter((finding) => rules.find((rule) => rule.id === finding.rule)?.colorDependent !== true)).toEqual([]);
  });

  it('kết quả hợp lệ theo schema, luật lỗi báo kèm mã luật', async () => {
    FrameChecksSchema.parse(await renderSample(sample('C-COPY-01', 'fail'), 'android-medium'));
    const broken: CheckRule = { id: 'C-COPY-99', severity: 'block', colorDependent: false, run: () => Promise.reject(new Error('hỏng')) };
    await expect(renderSample(sample('C-COPY-01', 'pass'), 'android-medium', { rules: [broken] })).rejects.toThrow('Luật C-COPY-99 lỗi: hỏng');
  });
});

describe('ngữ cảnh kiểm', () => {
  it('có dữ liệu project, token theo theme, danh sách frame và thiết bị', async () => {
    const seen: { ctx: CheckContext; viewport: { width: number; height: number }; frames: string[]; source: string; texts: string[] }[] = [];
    const capture: CheckRule = {
      id: 'C-COPY-03',
      severity: 'hint',
      colorDependent: true,
      run: async (page, ctx) => {
        // Project tạm bị xoá sau khi chạy xong, nên đọc hết dữ liệu lười ngay trong luật.
        seen.push({
          ctx,
          viewport: await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight })),
          frames: (await ctx.frames()).map((frame) => frame.id),
          source: await ctx.source(),
          texts: (await ctx.texts()).map((entry) => entry.text),
        });
        return [];
      },
    };
    await renderSample(sample('C-COPY-08', 'pass'), 'ios-se', { rules: [capture] });
    await renderSample(sample('C-COPY-08', 'pass'), 'android-compact', { theme: 'dark', rules: [capture] });
    const [first, second] = seen;
    if (!first || !second) throw new Error('luật không chạy');

    expect(first.viewport).toEqual({ width: 375, height: 667 });
    expect(second.viewport).toEqual({ width: 360, height: 800 });
    expect(first.ctx.deviceSpec).toMatchObject({ id: 'ios-se', statusBar: 20, minTarget: 44 });
    expect([first.ctx.themes, first.ctx.isFirstTheme, second.ctx.isFirstTheme]).toEqual([['light', 'dark'], true, false]);
    expect(first.ctx.tokens.vars.get('--color-text-primary')).toBe('#1F1D1A');
    expect(second.ctx.tokens.vars.get('--color-text-primary')).toBe('#F6F4F0');
    expect(first.ctx.fixtures).toMatchObject({ progress: { theoryDone: 412, views: 1204 } });
    expect(first.ctx.glossary?.terms.length).toBeGreaterThan(0);
    expect(first.ctx.sources?.sources).toEqual([]);
    expect(first.ctx.contrast?.themes.dark?.length).toBeGreaterThan(0);
    expect(first.ctx.project?.contentLanguage).toBe('vi');
    expect(first.ctx.screen).toMatchObject({ status: 'ok', value: { code: 'S01' } });
    expect(first.frames).toEqual(['S01', 'S02']);
    expect(first.source).toContain('data-fixture="progress.theoryDone"');
    expect(first.texts).toContain('Tiếp tục');
  });
});
