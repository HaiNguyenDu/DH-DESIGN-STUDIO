import { cp, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { SAMPLE, WS } from './env.js';
import { projectDir, request, waitFor } from './studio.js';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** ULID hợp lệ (Crockford base32) từ một mốc thời gian và số thứ tự: ổn định để ảnh chuẩn không đổi giữa các lần chạy. */
export function ulidAt(ms: number, n = 0): string {
  let time = '';
  for (let rest = ms, i = 0; i < 10; i += 1, rest = Math.floor(rest / 32)) time = ALPHABET[rest % 32] + time;
  let tail = '';
  for (let rest = n + 1, i = 0; i < 16; i += 1, rest = Math.floor(rest / 32)) tail = ALPHABET[rest % 32] + tail;
  return time + tail;
}

export type Who = { kind: 'human' | 'agent'; name: string };
export const HAI: Who = { kind: 'human', name: 'Hải' };
export const AGENT: Who = { kind: 'agent', name: 'designer-theory' };

export interface Seed {
  /** Số thứ tự, để sinh id cố định. */
  n: number;
  frame: string;
  node: string;
  offset?: { x: number; y: number };
  textQuote?: string;
  status?: 'open' | 'fixed' | 'closed' | 'wontfix';
  by?: Who;
  createdAt?: string;
  body?: string;
  /** Tin tiếp theo (trả lời), theo thứ tự. */
  replies?: Array<{ by: Who; body: string; at: string }>;
}

export const seedId = (n: number) => ulidAt(Date.parse('2026-10-29T03:00:00Z'), n);

/** Ghi một file comment hợp lệ vào project (ghi nguyên tử: file tạm rồi đổi tên). Trả về id. */
export async function writeComment(project: string, seed: Seed): Promise<string> {
  const id = seedId(seed.n);
  const createdAt = seed.createdAt ?? '2026-10-29T10:00:00+07:00';
  const status = seed.status ?? 'open';
  const by = seed.by ?? HAI;
  const version = await frameVersion(project, seed.frame);
  const offset = seed.offset ?? { x: 0.5, y: 0.5 };
  const rect = await nodeRect(project, seed.frame, seed.node);
  const messages = [{ id: ulidAt(Date.parse(createdAt), seed.n * 10), author: by, body: seed.body ?? 'Góp ý mẫu', at: createdAt }, ...(seed.replies ?? []).map((reply, index) => ({ id: ulidAt(Date.parse(reply.at), seed.n * 10 + index + 1), author: reply.by, body: reply.body, at: reply.at }))];
  const last = messages.at(-1);
  const comment = {
    schemaVersion: 1,
    id,
    project: `${WS}/${project}`,
    frame: seed.frame,
    frameVersion: version,
    anchor: {
      node: seed.node,
      offset,
      framePoint: { x: Math.round(rect.x + offset.x * rect.width), y: Math.round(rect.y + offset.y * rect.height) },
      ...(seed.textQuote ? { textQuote: seed.textQuote } : {}),
    },
    status,
    createdBy: by,
    createdAt,
    messages,
    ...(status === 'open' ? {} : { resolution: { status: status === 'closed' ? 'closed' : status, by: status === 'closed' ? HAI : (last?.author ?? AGENT), at: last?.at ?? createdAt, frameVersion: version } }),
  };
  await writeAtomic(project, id, comment);
  return id;
}

export async function writeAtomic(project: string, id: string, comment: unknown): Promise<void> {
  const dir = join(projectDir(WS, project), 'comments');
  await mkdir(dir, { recursive: true });
  const tmp = join(dir, `.${id}.tmp`);
  await writeFile(tmp, `${JSON.stringify(comment, null, 2)}\n`);
  await rename(tmp, join(dir, `${id}.json`));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- file JSON đọc từ đĩa, test tự kiểm từng trường
export const readComment = async (project: string, id: string): Promise<Record<string, any>> => JSON.parse(await readFile(join(projectDir(WS, project), 'comments', `${id}.json`), 'utf8'));

export async function commentFiles(project: string): Promise<string[]> {
  return (await readdir(join(projectDir(WS, project), 'comments')).catch(() => [] as string[])).filter((name) => name.endsWith('.json')).sort();
}

type CanvasFrames = { pages: Array<{ frames: Array<{ id: string; version: string | null; title?: string; name?: string }> }> };

export async function frameVersion(project: string, frame: string): Promise<string> {
  const canvas = await request<CanvasFrames>('GET', `/api/projects/${WS}/${project}/canvas`);
  const found = canvas.json.pages.flatMap((page) => page.frames).find((candidate) => candidate.id === frame);
  if (!found?.version) throw new Error(`Frame ${frame} chưa có phiên bản`);
  return found.version;
}

/** Hộp của `node` trong frame (CSS px) lấy từ bản đồ node mà renderer đã ghi cho phiên bản hiện tại. */
export async function nodeRect(project: string, frame: string, node: string, theme = 'light'): Promise<{ x: number; y: number; width: number; height: number }> {
  const version = await frameVersion(project, frame);
  const file = join(projectDir(WS, project), '.studio', 'nodes', frame, version, `${theme}.json`);
  await waitFor(async () => readFile(file).then(() => true, () => false), { timeoutMs: 60_000 });
  const map = JSON.parse(await readFile(file, 'utf8')) as { nodes: Record<string, { rect: { x: number; y: number; width: number; height: number } }> };
  const entry = map.nodes[node];
  if (!entry) throw new Error(`Bản đồ node của ${frame} không có ${node}`);
  return entry.rect;
}

/** Copy sample-project vào workspace nhưng bỏ những đường dẫn khớp `skip`; chờ server thấy đủ frame. */
export async function seedSampleWithout(project: string, skip: RegExp): Promise<void> {
  await cp(SAMPLE, projectDir(WS, project), { recursive: true, filter: (source) => !skip.test(source) });
  await waitFor(async () => {
    const canvas = await request<CanvasFrames>('GET', `/api/projects/${WS}/${project}/canvas`);
    return canvas.status === 200 && canvas.json.pages.some((page) => page.frames.length > 0);
  });
}

export const resetProject = (project: string) => rm(projectDir(WS, project), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });

export const pinOf = (page: Page, id: string): Locator => page.locator(`[data-testid="comment-pin"][data-pin="${id}"]`);

export async function centreOfLocator(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Phần tử không có hộp');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
