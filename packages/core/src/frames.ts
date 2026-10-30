import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, posix } from 'node:path';
import type { Project } from '@studio/contract';
import type { ProjectState } from './project-state.js';

export type FrameKind = 'screen' | 'state' | 'system';

export interface FrameRecord {
  /** `S07`, `S07@het-gio` hoặc `DS-colors` (docs/03 mục 2). */
  id: string;
  kind: FrameKind;
  name: string;
  /** Đường dẫn file HTML tính từ thư mục project, kiểu POSIX. */
  file: string;
  /** Mã màn của frame màn hình và frame trạng thái. */
  screen?: string;
  section?: string;
  device: Project['devices'][number];
  order: number;
}

/** Các frame của project, theo `screen.json` và `system/system.json` hợp lệ gần nhất. */
export function listFrames(state: ProjectState): FrameRecord[] {
  const project = state.project;
  if (!project) return [];
  const frames: FrameRecord[] = [];
  for (const screen of state.screens()) {
    const order = screen.order ?? Number(screen.code.slice(1)) * 10;
    frames.push({ id: screen.code, kind: 'screen', name: screen.name, file: `screens/${screen.code}/index.html`, screen: screen.code, section: screen.section, device: screen.device, order });
    for (const entry of screen.states) {
      frames.push({
        id: `${screen.code}@${entry.id}`,
        kind: 'state',
        name: `${screen.name} · ${entry.name}`,
        file: `screens/${screen.code}/${entry.file}`,
        screen: screen.code,
        section: screen.section,
        device: screen.device,
        order,
      });
    }
  }
  for (const page of state.system?.pages ?? []) {
    frames.push({ id: `DS-${page.slug}`, kind: 'system', name: page.name, file: `system/${page.file}`, device: project.defaultDevice, order: 0 });
  }
  return frames;
}

export const frameIdForFile = (frames: FrameRecord[], rel: string): string | undefined => frames.find((frame) => frame.file === rel)?.id;

const HASH_LENGTH = 12;
const REFERENCE = [/\b(?:href|src)\s*=\s*["']([^"']+)["']/gi, /url\(\s*["']?([^"')]+?)["']?\s*\)/gi, /@import\s+["']([^"']+)["']/gi];

const referencesIn = (text: string): string[] =>
  REFERENCE.flatMap((pattern) => [...text.matchAll(pattern)].map((match) => match[1] ?? '')).filter((ref) => ref !== '' && !/^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(ref));

const readIfExists = (path: string) =>
  readFile(path).then(
    (content) => content,
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT' || error.code === 'EISDIR') return undefined;
      throw error;
    },
  );

/** Băm nội dung mọi file trong `tokens/`, sắp theo đường dẫn. Không có thư mục `tokens/` thì trả về chuỗi rỗng. */
async function hashTokens(projectDir: string): Promise<string> {
  const files: string[] = [];
  const walk = async (rel: string): Promise<void> => {
    const entries = await readdir(join(projectDir, rel), { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return [];
      throw error;
    });
    for (const entry of entries) {
      const child = posix.join(rel, entry.name);
      if (entry.isDirectory()) await walk(child);
      else if (entry.isFile()) files.push(child);
    }
  };
  await walk('tokens');
  if (files.length === 0) return '';

  const hash = createHash('sha256');
  for (const rel of files.sort()) {
    const content = await readIfExists(join(projectDir, rel));
    if (content) hash.update(rel).update('\0').update(content).update('\0');
  }
  return hash.digest('hex');
}

/**
 * Phiên bản frame (docs/03 mục 2): 12 ký tự đầu của sha256 trên file HTML của frame, `screen.css` của màn,
 * mọi file trong `system/` mà chúng dùng (theo `href`, `src`, `url()`, `@import`, đi theo cả các CSS)
 * và nội dung toàn bộ `tokens/`, để sửa token lúc server tắt vẫn đổi phiên bản.
 * Trả về `null` khi file HTML của frame không còn.
 */
export async function computeFrameVersion(projectDir: string, frame: FrameRecord): Promise<string | null> {
  const html = await readIfExists(join(projectDir, frame.file));
  if (!html) return null;

  const contents = new Map<string, Uint8Array>([[frame.file, html]]);
  const queue: string[] = [frame.file];
  if (frame.screen) queue.push(`screens/${frame.screen}/screen.css`);

  for (let rel = queue.shift(); rel !== undefined; rel = queue.shift()) {
    let content = contents.get(rel);
    if (!content) {
      content = await readIfExists(join(projectDir, rel));
      if (!content) continue;
      contents.set(rel, content);
    }
    if (!/\.(?:html|css)$/.test(rel)) continue;
    for (const ref of referencesIn(Buffer.from(content).toString('utf8'))) {
      const target = posix.normalize(posix.join(dirname(rel), ref.split(/[?#]/)[0] ?? ''));
      if (target.startsWith('system/') && !contents.has(target) && !queue.includes(target)) queue.push(target);
    }
  }

  const hash = createHash('sha256');
  for (const rel of [...contents.keys()].sort()) hash.update(rel).update('\0').update(contents.get(rel) as Uint8Array).update('\0');
  hash.update('tokens\0').update(await hashTokens(projectDir));
  return hash.digest('hex').slice(0, HASH_LENGTH);
}
