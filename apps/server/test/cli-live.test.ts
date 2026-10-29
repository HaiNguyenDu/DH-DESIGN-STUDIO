import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { WS, FakeRenderer, WsClient, boot, cleanup, http, makeHome, stopAll } from './harness.js';
import type { RunningServer } from '../src/main.js';

const execFileAsync = promisify(execFile);
const BIN = resolve(import.meta.dirname, '../../../packages/cli/dist/bin.js');
const BUDGET_MS = 2000;

let home: string;
let server: RunningServer;
const clients: WsClient[] = [];

beforeAll(async () => {
  home = (await makeHome()).home;
  server = await boot(home, { core: { renderer: new FakeRenderer() } });
  await server.core.idle();
});
afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});
afterAll(async () => {
  await stopAll();
  await cleanup(home);
});

/** Chạy `studio` như một tiến trình riêng, chỉ biết STUDIO_HOME (không biết cổng server). */
const studio = (...args: string[]) => execFileAsync(process.execPath, [BIN, ...args], { env: { ...process.env, STUDIO_HOME: home } });

describe('AC26: studio project create khi server đang chạy', () => {
  it('client WS nhận project.created trong ≤ 2 s kể từ lúc chạy CLI, và REST liệt kê project mới', async () => {
    const client = await WsClient.connect(server.port);
    clients.push(client);
    const mark = client.mark();

    const started = performance.now();
    const { stdout } = await studio('project', 'create', `${WS}/tao-tu-cli`, '--name', 'Tạo từ CLI');
    expect(JSON.parse(stdout).project.slug).toBe('tao-tu-cli');

    const message = await client.waitFor('project.created', (data) => data.project === `${WS}/tao-tu-cli`, { from: mark, timeoutMs: BUDGET_MS });
    expect(message.data).toEqual({ project: `${WS}/tao-tu-cli`, name: 'Tạo từ CLI' });
    expect(message.at - started).toBeLessThanOrEqual(BUDGET_MS);

    const listed = await http(server.port, `/api/workspaces/${WS}/projects`);
    expect(listed.status).toBe(200);
    expect(listed.json<{ slug: string; name: string; errors: unknown[] }[]>().find((project) => project.slug === 'tao-tu-cli')).toMatchObject({ name: 'Tạo từ CLI', errors: [] });
  });

  it('workspace tạo bằng CLI rồi project trong đó: REST liệt kê được ngay', async () => {
    const client = await WsClient.connect(server.port);
    clients.push(client);
    const mark = client.mark();

    await studio('workspace', 'create', 'xuong-moi', '--name', 'Xưởng mới');
    await studio('project', 'create', 'xuong-moi/dau-tien', '--name', 'Đầu tiên');
    await client.waitFor('project.created', (data) => data.project === 'xuong-moi/dau-tien', { from: mark, timeoutMs: BUDGET_MS });

    const listed = await http(server.port, '/api/workspaces/xuong-moi/projects');
    expect(listed.json<{ slug: string }[]>().map((project) => project.slug)).toEqual(['dau-tien']);
  });
});
