import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright';
import { collectTexts } from './dom.js';
import { deviceSpec } from './devices.js';
import { frameFileOf, listProjectFrames, loadProjectData, loadScreen, screenCodeOf } from './project-data.js';
import { resolveTokens } from './tokens.js';
import type { CheckContext, Loaded, RunChecksInput } from './types.js';
import type { Screen } from '@studio/contract';

/** Dựng ngữ cảnh kiểm của một lượt chạy: dữ liệu project, token của theme, thiết bị và file nguồn của frame. */
export async function buildContext(page: Page, input: RunChecksInput): Promise<CheckContext> {
  const spec = deviceSpec(input.device, page.viewportSize());
  const data = await loadProjectData(input.projectDir);
  const code = screenCodeOf(input.frame);
  const screen: Loaded<Screen> = code ? await loadScreen(input.projectDir, code) : { status: 'missing' };
  const themes = data.project?.themes ?? [input.theme];
  // Frame lạ với `screen.json` (hỏng, chưa có) vẫn kiểm được qua URL page đang mở.
  const frameFile = (await frameFileOf(input.projectDir, input.frame, screen)) ?? (page.url().startsWith('file:') ? fileURLToPath(page.url()) : undefined);

  const cache = new Map<string, Promise<unknown>>();
  const memo = <T>(key: string, compute: () => Promise<T>): Promise<T> => {
    let value = cache.get(key) as Promise<T> | undefined;
    if (!value) {
      value = compute();
      cache.set(key, value);
    }
    return value;
  };

  return {
    ...input,
    themes,
    isFirstTheme: themes[0] === input.theme,
    deviceSpec: spec,
    project: data.project,
    tokens: resolveTokens(data.tokensCss, input.theme),
    fixtures: data.fixtures,
    glossary: data.glossary,
    sources: data.sources,
    contrast: data.contrast,
    screen,
    frameFile,
    frameRect: { x: 0, y: 0, width: spec.width, height: spec.height },
    frames: () => memo('frames', () => listProjectFrames(input.projectDir)),
    source: () => memo('source', async () => (frameFile ? readFile(frameFile, 'utf8').catch(() => '') : '')),
    texts: () => memo('texts', () => collectTexts(page)),
    memo,
  };
}
