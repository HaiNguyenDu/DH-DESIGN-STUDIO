import { readServerInfo, type ServerInfo } from '@studio/core';

/** Thời gian tối đa chờ server trả lời trước khi coi là không có server (AC23). */
export const PROBE_TIMEOUT_MS = 500;

export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export const serverUrl = (info: ServerInfo) => `http://127.0.0.1:${info.port}`;

/**
 * Server đang chạy cho `home`: `server.json` có, pid còn sống và server trả lời trong `PROBE_TIMEOUT_MS`.
 * File cũ (pid đã chết hoặc server không trả lời) thì `undefined`, và CLI tự chạy cục bộ.
 */
export async function findServer(home: string): Promise<ServerInfo | undefined> {
  const info = await readServerInfo(home);
  if (!info || !pidAlive(info.pid)) return undefined;
  try {
    const response = await fetch(`${serverUrl(info)}/api/workspaces`, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    await response.body?.cancel();
    return response.ok ? info : undefined;
  } catch {
    return undefined;
  }
}
