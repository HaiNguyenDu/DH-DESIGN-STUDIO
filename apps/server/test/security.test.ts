import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REF, FakeRenderer, WsClient, boot, cleanup, http, makeHome, stopAll } from './harness.js';
import type { RunningServer } from '../src/main.js';

let home: string;
let server: RunningServer;

beforeAll(async () => {
  home = (await makeHome()).home;
  server = await boot(home, { core: { renderer: new FakeRenderer({ concurrency: 2 }) } });
});
afterAll(async () => {
  await stopAll();
  await cleanup(home);
});

const rejected = (promise: Promise<WsClient>) => promise.then(() => 'mở được', (error: Error & { statusCode?: number }) => error.statusCode ?? error.message);

describe('AC17: chống DNS rebinding', () => {
  it('AC17: Host hợp lệ (127.0.0.1:<cổng> và localhost:<cổng>) được nhận trên cả hai cổng', async () => {
    for (const port of [server.port, server.framePort]) {
      for (const host of [`127.0.0.1:${port}`, `localhost:${port}`, `LOCALHOST:${port}`]) {
        const res = await http(port, port === server.port ? '/api/workspaces' : '/__studio/runtime.js', { headers: { host } });
        expect(res.status, `${host}`).toBe(200);
      }
    }
  });

  it.each([
    ['tên miền lạ', () => 'evil.example.com'],
    ['tên miền lạ kèm đúng cổng', () => `evil.example.com:${server.port}`],
    ['127.0.0.1 nhưng sai cổng', () => '127.0.0.1:9999'],
    ['127.0.0.1 không có cổng', () => '127.0.0.1'],
    ['cổng của frame origin dùng trên app', () => `127.0.0.1:${server.framePort}`],
    ['host tiền tố đánh lừa', () => `127.0.0.1.evil.com:${server.port}`],
  ])('AC17: REST trên 4317 từ chối Host %s bằng 403', async (_name, host) => {
    const res = await http(server.port, '/api/workspaces', { headers: { host: host() } });
    expect(res.status).toBe(403);
    expect(res.body).not.toContain('Starnest');
  });

  it('AC17: frame origin 4318 từ chối Host lạ và Host của cổng app', async () => {
    const path = `/${REF}/screens/S01/index.html`;
    expect((await http(server.framePort, path, { headers: { host: 'evil.example.com' } })).status).toBe(403);
    expect((await http(server.framePort, path, { headers: { host: `127.0.0.1:${server.port}` } })).status).toBe(403);
    expect((await http(server.framePort, path)).status).toBe(200);
  });

  it('AC17: request ghi có Origin lạ bị từ chối; Origin cùng origin được nhận', async () => {
    const evil = await http(server.port, '/api/workspaces', { method: 'POST', headers: { origin: 'https://evil.example.com' }, body: { name: 'Bị chặn' } });
    expect(evil.status).toBe(403);
    expect((await http(server.port, '/api/workspaces')).json<unknown[]>().length).toBe(1);
    const same = await http(server.port, '/api/workspaces', { method: 'POST', headers: { origin: `http://127.0.0.1:${server.port}` }, body: { name: 'Được nhận' } });
    expect(same.status).toBe(201);
  });

  it('AC17: WS upgrade có Origin lạ bị từ chối', async () => {
    for (const origin of ['https://evil.example.com', 'http://127.0.0.1:9999', `http://127.0.0.1.evil.com:${server.port}`, 'null']) {
      expect(await rejected(WsClient.connect(server.port, { Origin: origin })), origin).toBe(403);
    }
  });

  it('AC17: WS upgrade có Host lạ bị từ chối', async () => {
    expect(await rejected(WsClient.connect(server.port, { Host: 'evil.example.com' }))).toBe(403);
    expect(await rejected(WsClient.connect(server.port, { Host: `evil.example.com:${server.port}` }))).toBe(403);
  });

  it('AC17: WS upgrade với Origin cùng origin (127.0.0.1 hoặc localhost) và không Origin được nhận', async () => {
    for (const headers of [{ Origin: `http://127.0.0.1:${server.port}` }, { Origin: `http://localhost:${server.port}`, Host: `localhost:${server.port}` }, {}]) {
      const client = await WsClient.connect(server.port, headers);
      expect(client.open).toBe(true);
      await client.close();
    }
  });
});
