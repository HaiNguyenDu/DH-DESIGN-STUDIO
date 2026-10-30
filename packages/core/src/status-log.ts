import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ScreenStatus } from '@studio/contract';
import { fileQueue } from './write-queue.js';

/** Một dòng của `.studio/status-log.jsonl`: màn tự đổi trạng thái vì file của frame đổi (docs/03 mục 5). */
export interface StatusLogEntry {
  at: string;
  screen: string;
  from: ScreenStatus;
  to: ScreenStatus;
  reason: 'file-changed';
  /** Phiên bản mới của frame đã đổi. */
  version: string;
}

export const statusLogPath = (projectDir: string) => join(projectDir, '.studio', 'status-log.jsonl');

/** Thêm một dòng vào cuối log, tuần tự theo từng file. */
export function appendStatusLog(projectDir: string, entry: StatusLogEntry): Promise<void> {
  const file = statusLogPath(projectDir);
  return fileQueue.run(file, async () => {
    await mkdir(join(file, '..'), { recursive: true });
    await appendFile(file, `${JSON.stringify(entry)}\n`);
  });
}

export async function readStatusLog(projectDir: string): Promise<StatusLogEntry[]> {
  const text = await readFile(statusLogPath(projectDir), 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return '';
    throw error;
  });
  return text.split('\n').filter((line) => line.trim() !== '').map((line) => JSON.parse(line) as StatusLogEntry);
}
