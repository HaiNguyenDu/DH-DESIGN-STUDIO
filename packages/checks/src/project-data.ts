import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import {
  FixturesSchema,
  GlossarySchema,
  ProjectSchema,
  ScreenSchema,
  SourcesSchema,
  SystemSchema,
  TokensContrastSchema,
  type Screen,
} from '@studio/contract';
import type { z } from 'zod';
import type { FrameEntry, Loaded } from './types.js';

export async function readIfExists(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT' || (error as NodeJS.ErrnoException).code === 'EISDIR') return undefined;
    throw error;
  }
}

export async function loadJson<S extends z.ZodType>(path: string, schema: S): Promise<Loaded<z.infer<S>>> {
  const text = await readIfExists(path);
  if (text === undefined) return { status: 'missing' };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    return { status: 'invalid', message: `JSON hỏng: ${(error as Error).message}` };
  }
  const parsed = schema.safeParse(json);
  if (parsed.success) return { status: 'ok', value: parsed.data };
  return { status: 'invalid', message: parsed.error.issues.map((issue) => `${issue.path.join('.') || '(gốc)'}: ${issue.message}`).join('; ') };
}

const valueOf = <T>(loaded: Loaded<T>): T | undefined => (loaded.status === 'ok' ? loaded.value : undefined);

/** Dữ liệu dùng chung của project. File thiếu hoặc không hợp lệ thì trường tương ứng là `undefined` (core đã báo lỗi file). */
export async function loadProjectData(projectDir: string) {
  const [project, fixtures, glossary, sources, contrast, tokensCss] = await Promise.all([
    loadJson(join(projectDir, 'project.json'), ProjectSchema),
    loadJson(join(projectDir, 'data/fixtures.json'), FixturesSchema),
    loadJson(join(projectDir, 'data/glossary.json'), GlossarySchema),
    loadJson(join(projectDir, 'assets/SOURCES.json'), SourcesSchema),
    loadJson(join(projectDir, 'system/tokens.contrast.json'), TokensContrastSchema),
    readIfExists(join(projectDir, 'system/tokens.css')),
  ]);
  return {
    project: valueOf(project),
    fixtures: valueOf(fixtures),
    glossary: valueOf(glossary),
    sources: valueOf(sources),
    contrast: valueOf(contrast),
    tokensCss: tokensCss ?? '',
  };
}

/** `S07` hoặc `S07@het-gio` → `S07`; frame Design System không có màn. */
export const screenCodeOf = (frame: string): string | undefined => (frame.startsWith('DS-') ? undefined : frame.split('@')[0]);

export const loadScreen = (projectDir: string, code: string): Promise<Loaded<Screen>> => loadJson(join(projectDir, 'screens', code, 'screen.json'), ScreenSchema);

/** File HTML của frame, tính từ `screen.json` / `system.json` hợp lệ. */
export async function frameFileOf(projectDir: string, frame: string, screen: Loaded<Screen>): Promise<string | undefined> {
  if (frame.startsWith('DS-')) {
    const system = valueOf(await loadJson(join(projectDir, 'system/system.json'), SystemSchema));
    const page = system?.pages.find((entry) => `DS-${entry.slug}` === frame);
    return page && join(projectDir, 'system', page.file);
  }
  const [code, state] = frame.split('@');
  if (state === undefined) return join(projectDir, 'screens', code ?? '', 'index.html');
  const entry = valueOf(screen)?.states.find((candidate) => candidate.id === state);
  return entry && join(projectDir, 'screens', code ?? '', entry.file);
}

/** Mọi frame của project (docs/03 mục 2), theo `screen.json` và `system.json` hợp lệ. */
export async function listProjectFrames(projectDir: string): Promise<FrameEntry[]> {
  const frames: FrameEntry[] = [];
  const dirs = await readdir(join(projectDir, 'screens'), { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return [];
    throw error;
  });
  for (const dir of dirs.filter((entry) => entry.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const screen = valueOf(await loadScreen(projectDir, dir.name));
    if (!screen) continue;
    frames.push({ id: screen.code, file: join(projectDir, 'screens', screen.code, 'index.html') });
    for (const state of screen.states) frames.push({ id: `${screen.code}@${state.id}`, file: join(projectDir, 'screens', screen.code, state.file) });
  }
  const system = valueOf(await loadJson(join(projectDir, 'system/system.json'), SystemSchema));
  for (const page of system?.pages ?? []) frames.push({ id: `DS-${page.slug}`, file: join(projectDir, 'system', page.file) });
  return frames;
}
