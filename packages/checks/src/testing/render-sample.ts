import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { CheckCounts, FrameChecks, FrameFacts, ProjectFinding } from '@studio/contract';
import { chromium, type Browser } from 'playwright';
import { DEVICES, type DeviceId } from '../devices.js';
import { collectFrameFacts, runChecks, runProjectWideChecks } from '../index.js';
import { listProjectFrames } from '../project-data.js';
import type { CheckRule, ProjectRule, ThemeName } from '../types.js';

export const FIXTURES_DIR = fileURLToPath(new URL('../../fixtures', import.meta.url));
const BASE_DIR = join(FIXTURES_DIR, '_base');

export interface RenderSampleOptions {
  theme?: ThemeName;
  /** Frame cần kiểm, mặc định `S01`. */
  frame?: string;
  /** Bộ luật thay cho `rules` của registry. */
  rules?: readonly CheckRule[];
}

let browser: Promise<Browser> | undefined;

/** Đóng Chromium dùng chung của `renderSample`. Gọi trong `afterAll`. */
export async function closeSampleBrowser(): Promise<void> {
  const open = browser;
  browser = undefined;
  await (await open)?.close();
}

/**
 * Mở một mẫu bằng Chromium thật đúng kích thước thiết bị rồi chạy bộ kiểm.
 * Mẫu là thư mục chỉ chứa phần khác với project nền `fixtures/_base` (HTML, `screen.json`, `fixtures.json`,
 * `glossary.json`, `SOURCES.json`, tokens…). Hai phần được trộn vào một project tạm, file của mẫu thắng.
 */
export async function renderSample(sampleDir: string, device: DeviceId, options: RenderSampleOptions = {}): Promise<FrameChecks> {
  const theme = options.theme ?? 'light';
  const frame = options.frame ?? 'S01';
  const spec = DEVICES[device];
  const projectDir = await mkdtemp(join(tmpdir(), 'studio-checks-'));
  try {
    await cp(BASE_DIR, projectDir, { recursive: true });
    await cp(sampleDir, projectDir, { recursive: true });
    browser ??= chromium.launch({ headless: true });
    const context = await (await browser).newContext({ viewport: { width: spec.width, height: spec.height }, deviceScaleFactor: 1, colorScheme: theme });
    try {
      const page = await context.newPage();
      const file = frame.includes('@') ? `${frame.split('@')[1]}.html` : 'index.html';
      await page.goto(pathToFileURL(join(projectDir, 'screens', frame.split('@')[0] ?? frame, file)).href, { waitUntil: 'load' });
      await page.evaluate((name) => document.documentElement.setAttribute('data-theme', name), theme);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      return await runChecks(page, { frame, version: '000000000000', theme, device, projectDir }, options.rules);
    } finally {
      await context.close();
    }
  } finally {
    await rm(projectDir, { recursive: true, force: true });
  }
}

/**
 * Như `renderSample` nhưng cho luật xuyên màn: mở mọi frame màn hình của project mẫu ở theme light, đo từng frame
 * bằng `collectFrameFacts` rồi chạy `runProjectWideChecks`.
 */
export async function renderProjectSample(sampleDir: string, device: DeviceId, ruleSet?: readonly ProjectRule[]): Promise<{ findings: ProjectFinding[]; counts: CheckCounts; facts: FrameFacts[] }> {
  const spec = DEVICES[device];
  const projectDir = await mkdtemp(join(tmpdir(), 'studio-checks-'));
  try {
    await cp(BASE_DIR, projectDir, { recursive: true });
    await cp(sampleDir, projectDir, { recursive: true });
    browser ??= chromium.launch({ headless: true });
    const frames = (await listProjectFrames(projectDir)).filter((frame) => !frame.id.startsWith('DS-'));
    const facts: FrameFacts[] = [];
    for (const frame of frames) {
      const context = await (await browser).newContext({ viewport: { width: spec.width, height: spec.height }, deviceScaleFactor: 1, colorScheme: 'light' });
      try {
        const page = await context.newPage();
        await page.goto(pathToFileURL(frame.file).href, { waitUntil: 'load' });
        await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        facts.push(await collectFrameFacts(page, { frame: frame.id, version: '000000000000', theme: 'light' }));
      } finally {
        await context.close();
      }
    }
    const result = await runProjectWideChecks({ projectDir, frames: frames.map((frame) => frame.id), facts }, ruleSet);
    return { ...result, facts };
  } finally {
    await rm(projectDir, { recursive: true, force: true });
  }
}
