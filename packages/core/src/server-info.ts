import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { writeJsonAtomic } from './atomic-write.js';

/** `$STUDIO_HOME/server.json`: server đang chạy, để CLI dùng chung renderer thay vì mở Chromium thứ hai. */
export interface ServerInfo {
  pid: number;
  port: number;
  framePort: number;
  startedAt: string;
}

export const serverInfoPath = (home: string) => join(home, 'server.json');

export const writeServerInfo = (home: string, info: ServerInfo): Promise<void> => writeJsonAtomic(serverInfoPath(home), info);

/** Xoá `server.json` khi tắt. Chỉ xoá khi file còn là của `pid` này, để server tắt chậm không xoá file của server mới. */
export async function removeServerInfo(home: string, pid: number = process.pid): Promise<void> {
  const current = await readServerInfo(home);
  if (current && current.pid !== pid) return;
  await rm(serverInfoPath(home), { force: true });
}

/** Nội dung `server.json`; không có file hoặc sai dạng thì `undefined`. Còn sống hay không do bên gọi kiểm. */
export async function readServerInfo(home: string): Promise<ServerInfo | undefined> {
  try {
    const data = JSON.parse(await readFile(serverInfoPath(home), 'utf8')) as Partial<ServerInfo>;
    const { pid, port, framePort, startedAt } = data;
    const valid = [pid, port, framePort].every((value) => Number.isInteger(value)) && typeof startedAt === 'string';
    return valid ? (data as ServerInfo) : undefined;
  } catch {
    return undefined;
  }
}
