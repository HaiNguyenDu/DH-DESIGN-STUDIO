import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readServerInfo, removeServerInfo, serverInfoPath, writeServerInfo, type ServerInfo } from './server-info.js';

describe('AC23: $STUDIO_HOME/server.json', () => {
  let home: string;
  const info: ServerInfo = { pid: process.pid, port: 4317, framePort: 4318, startedAt: '2026-10-30T03:00:00.000Z' };

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), 'studio-server-info-'));
  });
  afterEach(() => rm(home, { recursive: true, force: true }));

  it('ghi {pid, port, framePort, startedAt} rồi xoá khi tắt', async () => {
    await writeServerInfo(home, info);
    expect(JSON.parse(await readFile(serverInfoPath(home), 'utf8'))).toEqual(info);
    expect(await readServerInfo(home)).toEqual(info);

    await removeServerInfo(home);
    expect(await readServerInfo(home)).toBeUndefined();
    await expect(readFile(serverInfoPath(home), 'utf8')).rejects.toThrow();
  });

  it('xoá khi chưa có file không lỗi', async () => {
    await expect(removeServerInfo(home)).resolves.toBeUndefined();
  });

  it('không xoá file của server khác (pid khác) đã ghi đè', async () => {
    await writeServerInfo(home, { ...info, pid: process.pid + 1 });
    await removeServerInfo(home);
    expect((await readServerInfo(home))?.pid).toBe(process.pid + 1);
  });

  it('file hỏng hoặc thiếu trường thì coi như không có server', async () => {
    await writeFile(serverInfoPath(home), '{ không phải json');
    expect(await readServerInfo(home)).toBeUndefined();
    await writeFile(serverInfoPath(home), JSON.stringify({ pid: 1, port: 4317 }));
    expect(await readServerInfo(home)).toBeUndefined();
  });
});
