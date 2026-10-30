import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { CheckFindingSchema, FrameChecksSchema } from '@studio/contract';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { rules } from './registry.js';
import { closeSampleBrowser, FIXTURES_DIR, renderSample } from './testing/render-sample.js';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

// Luật chỉ gắn vào frame (không gắn phần tử): không đòi `node`.
const FRAME_LEVEL = new Set(['C-CONTRACT-03', 'C-CONTRACT-04', 'C-STYLE-06']);
// Mẫu mà vi phạm nằm trong CSS của frame chứ không ở phần tử nào.
const FRAME_LEVEL_SAMPLES = new Set(['C-ASSET-05/fail-font-face', 'C-ASSET-05/fail-link']);

const dirs = (path: string) => readdirSync(path, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
const samplesOf = (rule: string) => dirs(join(FIXTURES_DIR, rule));

afterAll(closeSampleBrowser);

describe.each(rules.map((rule) => rule.id))('%s', (id) => {
  const samples = samplesOf(id);

  it('có ít nhất một mẫu đạt và một mẫu không đạt', () => {
    expect(samples.some((name) => name.startsWith('pass'))).toBe(true);
    expect(samples.some((name) => name.startsWith('fail'))).toBe(true);
  });

  it.each(samples.filter((name) => name.startsWith('pass')))('mẫu %s: không có finding của luật', async (name) => {
    const checks = await renderSample(join(FIXTURES_DIR, id, name), 'android-medium');
    expect(checks.findings.filter((finding) => finding.rule === id)).toEqual([]);
  });

  it.each(samples.filter((name) => name.startsWith('fail')))('mẫu %s: có finding hợp lệ của luật', async (name) => {
    const checks = await renderSample(join(FIXTURES_DIR, id, name), 'android-medium');
    FrameChecksSchema.parse(checks);
    const found = checks.findings.filter((finding) => finding.rule === id);
    expect(found.length).toBeGreaterThanOrEqual(1);
    const severity = rules.find((rule) => rule.id === id)?.severity;
    for (const finding of found) {
      CheckFindingSchema.parse(finding);
      expect(finding.severity).toBe(severity);
      expect(finding.theme).toBe('light');
      expect(finding.rect).toBeDefined();
      expect(finding.measured).toBeDefined();
      expect(finding.expected).toBeDefined();
      expect(finding.fix).toBeTruthy();
    }
    if (!FRAME_LEVEL.has(id) && !FRAME_LEVEL_SAMPLES.has(`${id}/${name}`)) expect(found.some((finding) => finding.node !== undefined)).toBe(true);
  });
});
