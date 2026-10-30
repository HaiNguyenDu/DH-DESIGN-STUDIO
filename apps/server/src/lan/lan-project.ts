import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

const SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export const isSlug = (value: string): boolean => SLUG.test(value) && !value.includes('..');

export const projectDir = (home: string, workspace: string, project: string): string =>
  path.join(home, 'workspaces', workspace, 'projects', project);

export interface LoadedProject {
  workspace: string;
  slug: string;
  name: string;
  dir: string;
}

export interface FrameInfo {
  id: string;
  name: string;
}

async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return undefined;
  }
}

/** null if the slug is invalid or the project has no valid project.json. */
export async function loadProject(
  home: string,
  workspace: string,
  slug: string,
): Promise<LoadedProject | null> {
  if (!isSlug(workspace) || !isSlug(slug)) return null;
  const dir = projectDir(home, workspace, slug);
  const meta = await readJson(path.join(dir, 'project.json'));
  if (typeof meta !== 'object' || meta === null) return null;
  const name = (meta as { name?: unknown }).name;
  return { workspace, slug, name: typeof name === 'string' && name ? name : slug, dir };
}

export async function readFrames(dir: string): Promise<FrameInfo[]> {
  let entries: string[];
  try {
    entries = await readdir(path.join(dir, 'screens'));
  } catch {
    return [];
  }
  const frames: FrameInfo[] = [];
  for (const id of entries) {
    try {
      const html = await readFile(path.join(dir, 'screens', id, 'index.html'), 'utf8');
      const title = /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1]?.trim();
      frames.push({ id, name: title || id });
    } catch {
      // not a screen folder
    }
  }
  return frames.sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
}

export async function readFlows(dir: string): Promise<unknown[]> {
  const data = await readJson(path.join(dir, 'flows', 'flows.json'));
  if (Array.isArray(data)) return data;
  const flows = (data as { flows?: unknown } | undefined)?.flows;
  return Array.isArray(flows) ? flows : [];
}

/** Start of the first flow; if missing (or not an existing screen), the smallest screen id. */
export function pickStartFrame(flows: unknown[], frames: FrameInfo[]): string | null {
  const start = (flows[0] as { start?: unknown } | undefined)?.start;
  if (typeof start === 'string' && frames.some((f) => f.id === start)) return start;
  return frames[0]?.id ?? null;
}

export async function isFile(file: string): Promise<boolean> {
  try {
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}
