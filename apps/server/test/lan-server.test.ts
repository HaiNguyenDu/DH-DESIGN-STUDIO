import { mkdir, readFile, writeFile } from 'node:fs/promises';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { injectRuntime, RUNTIME_ROUTE } from '@studio/frame-runtime';
import { FRAME_CSP } from '../src/common/security.js';
import { DEFAULT_APP_PORT, DEFAULT_FRAME_PORT } from '../src/main.js';
import {
  enableLan,
  FIXTURE_HOME,
  frameBaseOf,
  getPrototype,
  isRefused,
  OTHER_PROJECT,
  postJson,
  PROJECT,
  request,
  SECRET,
  startHarness,
  T0,
  TWO_HOURS,
  upgradeStatus,
  WS,
} from './helpers.js';
import type { Harness, Res } from './helpers.js';

const FRAME_CSP_DOCS =
  "default-src 'self'; img-src 'self' data:; font-src 'self'; style-src 'self' 'unsafe-inline'";
const S07 = path.join('workspaces', WS, 'projects', PROJECT, 'screens', 'S07', 'index.html');
const TOKENS_CSS = path.join('workspaces', WS, 'projects', PROJECT, 'system', 'tokens.css');

const cspDirectives = (csp: string) =>
  new Map(
    csp
      .split(';')
      .map((d) => d.trim().split(/\s+/))
      .filter((d) => d[0])
      .map(([name, ...values]) => [name!, values]),
  );

function expectSecurityHeaders(res: Pick<Res, 'headers'>) {
  expect(res.headers['cache-control']).toBe('no-store');
  expect(res.headers['referrer-policy']).toBe('no-referrer');
  expect(res.headers['x-content-type-options']).toBe('nosniff');
  expect(res.headers['content-security-policy']).toBeTruthy();
}

let h: Harness;
const listenSpy = vi.spyOn(net.Server.prototype, 'listen');

beforeEach(async () => {
  listenSpy.mockClear();
  h = await startHarness();
});

afterEach(async () => {
  await h.close();
});

const listeners = () => listenSpy.mock.contexts as net.Server[];

describe('AC1: mặc định chỉ nghe 127.0.0.1', () => {
  it('cổng mặc định là 4317/4318', () => {
    expect(DEFAULT_APP_PORT).toBe(4317);
    expect(DEFAULT_FRAME_PORT).toBe(4318);
  });

  it('mọi listener bind 127.0.0.1, không có listener LAN khi chưa bật', () => {
    // Local app (4317) and local frame origin (4318).
    const servers = listeners();
    expect(servers).toHaveLength(2);
    for (const s of servers) {
      const addr = s.address() as AddressInfo;
      expect(addr.address).toBe('127.0.0.1');
      expect(addr.address).not.toBe('0.0.0.0');
      expect(addr.address).not.toBe('::');
    }
  });

  it('GET /api/lan trả {enabled:false}', async () => {
    const res = await request(`${h.local}/api/lan`);
    expect(res.status).toBe(200);
    expect(res.json()).toEqual({ enabled: false });
  });
});

describe('AC2: bật LAN', () => {
  it('POST /api/lan trả url đúng dạng, token base64url ≥ 128 bit, expiresAt = now + 2 giờ', async () => {
    const res = await postJson(`${h.local}/api/lan`, { workspace: WS, project: PROJECT });
    expect(res.status).toBe(200);
    const body = res.json() as { enabled: boolean; workspace: string; project: string; url: string; expiresAt: string };
    expect(body).toMatchObject({ enabled: true, workspace: WS, project: PROJECT });
    const m = /^http:\/\/127\.0\.0\.1:(\d+)\/p\/starnest\/hoc-lai-o-to\?token=([A-Za-z0-9_-]+)$/.exec(body.url);
    expect(m).not.toBeNull();
    const token = m![2]!;
    expect(Buffer.from(token, 'base64url').length * 8).toBeGreaterThanOrEqual(128);
    expect(new Date(body.expiresAt).getTime()).toBe(T0 + TWO_HOURS);

    // Listener LAN là cổng trong url, bind đúng lanHost.
    const lanPort = Number(m![1]);
    const localPorts = [h.server.port, h.server.framePort];
    const lan = listeners().filter((s) => s.listening && !localPorts.includes((s.address() as AddressInfo).port));
    expect(lan).toHaveLength(2);
    expect(lan.map((s) => (s.address() as AddressInfo).port)).toContain(lanPort);
    for (const s of lan) expect((s.address() as AddressInfo).address).toBe('127.0.0.1');

    // Timer tự tắt đặt đúng 2 giờ.
    expect([...h.timer.pending.values()].map((t) => t.ms)).toEqual([TWO_HOURS]);

    const status = await request(`${h.local}/api/lan`);
    expect(status.json()).toEqual(body);
  });

  it('bật hai lần cho hai token khác nhau, token cũ chuyển LAN_LINK_EXPIRED', async () => {
    const first = await enableLan(h);
    const second = await enableLan(h);
    expect(second.token).not.toBe(first.token);
    expect(h.timer.pending.size).toBe(1);

    const old = await getPrototype(second.appOrigin, first.token);
    expect(old.status).toBe(401);
    expect(old.json()).toEqual({ code: 'LAN_LINK_EXPIRED' });
    expect((await getPrototype(second.appOrigin, second.token)).status).toBe(200);
  });

  it('project không tồn tại trả 404 PROJECT_NOT_FOUND', async () => {
    for (const body of [
      { workspace: WS, project: 'khong-co' },
      { workspace: 'khong-co', project: PROJECT },
      { workspace: WS, project: '../../..' },
      {},
    ]) {
      const res = await postJson(`${h.local}/api/lan`, body);
      expect(res.status).toBe(404);
      expect(res.json()).toEqual({ code: 'PROJECT_NOT_FOUND' });
    }
    expect((await request(`${h.local}/api/lan`)).json()).toEqual({ enabled: false });
  });

  it('không có mạng LAN trả 503 LAN_NO_NETWORK', async () => {
    await h.close();
    h = await startHarness({
      host: undefined,
      networkInterfaces: () => ({
        lo0: [{ address: '127.0.0.1', netmask: '255.0.0.0', family: 'IPv4', mac: '', internal: true, cidr: null }],
      }),
    });
    const res = await postJson(`${h.local}/api/lan`, { workspace: WS, project: PROJECT });
    expect(res.status).toBe(503);
    expect(res.json()).toEqual({ code: 'LAN_NO_NETWORK' });
    expect((await request(`${h.local}/api/lan`)).json()).toEqual({ enabled: false });
  });

  it('từ chối bind wildcard 0.0.0.0 / ::', async () => {
    for (const lanHost of ['0.0.0.0', '::']) {
      await h.close();
      listenSpy.mockClear();
      h = await startHarness({ host: lanHost });
      const res = await postJson(`${h.local}/api/lan`, { workspace: WS, project: PROJECT });
      expect(res.status).toBe(503);
      expect(res.json()).toEqual({ code: 'LAN_NO_NETWORK' });
      for (const s of listeners()) expect((s.address() as AddressInfo | null)?.address).not.toBe(lanHost);
    }
  });
});

describe('AC3: token hợp lệ', () => {
  it('GET /api/lan/prototype trả project, startFrame, frames, flows, frameBase', async () => {
    const e = await enableLan(h);
    const res = await getPrototype(e.appOrigin, e.token);
    expect(res.status).toBe(200);
    const body = res.json() as Record<string, unknown>;
    expect(body.project).toEqual({ workspace: WS, slug: PROJECT, name: 'Học lái ô tô' });
    expect(body.startFrame).toBe('S06');
    expect(body.frames).toEqual([
      { id: 'S06', name: 'Bài học' },
      { id: 'S07', name: 'Chi tiết bài học' },
    ]);
    const flowsFile = path.join(FIXTURE_HOME, 'workspaces', WS, 'projects', PROJECT, 'flows', 'flows.json');
    expect(body.flows).toEqual((JSON.parse(await readFile(flowsFile, 'utf8')) as { flows: unknown[] }).flows);
    expect(body.expiresAt).toBe(new Date(T0 + TWO_HOURS).toISOString());
    const frameBase = body.frameBase as string;
    expect(frameBase).toMatch(new RegExp(`^http://127\\.0\\.0\\.1:\\d+/__lan/${e.token}/starnest/hoc-lai-o-to/$`));
    expect(new URL(frameBase).port).not.toBe(new URL(e.appOrigin).port);
  });

  it('frame S07 trả HTML với CSP đúng chuỗi docs, script điều hướng đã chèn, file đĩa không bị sửa', async () => {
    const e = await enableLan(h);
    const frameBase = await frameBaseOf(e);
    const before = await readFile(path.join(h.home, S07), 'utf8');

    const res = await request(`${frameBase}screens/S07/index.html`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/html/);
    expect(res.headers['content-security-policy']).toBe(FRAME_CSP_DOCS);
    expect(FRAME_CSP).toBe(FRAME_CSP_DOCS);
    expect(res.text).toContain(`<script src="${RUNTIME_ROUTE}" data-mode="canvas"></script></body>`);
    expect(res.text).toBe(injectRuntime(before, undefined));

    expect(await readFile(path.join(h.home, S07), 'utf8')).toBe(before);
    expect(before).not.toContain('<script');

    const nav = await request(new URL(RUNTIME_ROUTE, frameBase).href);
    expect(nav.status).toBe(200);
    expect(nav.headers['content-type']).toMatch(/javascript/);
    expect(nav.text).not.toContain(e.token);
  });

  it('CSS tương đối ../../system/tokens.css tải được', async () => {
    const e = await enableLan(h);
    const frameBase = await frameBaseOf(e);
    const cssUrl = new URL('../../system/tokens.css', `${frameBase}screens/S07/index.html`).href;
    expect(cssUrl).toBe(`${frameBase}system/tokens.css`);
    const res = await request(cssUrl);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/css/);
    expect(res.text).toBe(await readFile(path.join(h.home, TOKENS_CSS), 'utf8'));
  });

  it('route frame chỉ phục vụ screens/, system/, assets/; file khác trong project trả 404', async () => {
    const dir = path.join(h.home, 'workspaces', WS, 'projects', PROJECT);
    await mkdir(path.join(dir, 'comments'), { recursive: true });
    await writeFile(path.join(dir, 'comments', '01J.json'), JSON.stringify({ body: SECRET }));
    await mkdir(path.join(dir, 'reviews', 'round-01', 'snapshots'), { recursive: true });
    await writeFile(path.join(dir, 'reviews', 'round-01', 'snapshots', 'S07.png'), SECRET);
    await writeFile(path.join(dir, 'brief.md'), SECRET);

    const e = await enableLan(h);
    const frameBase = await frameBaseOf(e);
    for (const rel of [
      'comments/01J.json',
      'reviews/round-01/snapshots/S07.png',
      'brief.md',
      'project.json',
      'flows/flows.json',
    ]) {
      const res = await request(`${frameBase}${rel}`);
      expect(res.status, rel).toBe(404);
      expect(res.text).not.toContain(SECRET);
    }

    expect((await request(`${frameBase}screens/S07/index.html`)).status).toBe(200);
    const css = new URL('../../system/tokens.css', `${frameBase}screens/S07/index.html`).href;
    expect((await request(css)).status).toBe(200);
  });

  it('HEAD prototype trả 200 không có body', async () => {
    const e = await enableLan(h);
    const res = await request(`${e.appOrigin}/api/lan/prototype?token=${e.token}`, { method: 'HEAD' });
    expect(res.status).toBe(200);
    expect(res.text).toBe('');
  });

  it('vỏ app /p/<ws>/<p> không chứa dữ liệu project', async () => {
    const e = await enableLan(h);
    const res = await request(e.url);
    expect(res.status).toBe(200);
    expect(res.text).not.toContain('Học lái');
    expect(res.text).not.toContain(e.token);
  });
});

describe('AC4: token sai hoặc thiếu', () => {
  it('prototype: thiếu/rỗng/sai token trả 401 LAN_TOKEN_INVALID, không lộ dữ liệu project', async () => {
    const e = await enableLan(h);
    const wrong = `${e.token.slice(0, -2)}${e.token.endsWith('AA') ? 'BB' : 'AA'}`;
    for (const p of [
      '/api/lan/prototype',
      '/api/lan/prototype?token=',
      `/api/lan/prototype?token=${wrong}`,
      '/api/lan/prototype?token=abc',
    ]) {
      const res = await request(`${e.appOrigin}${p}`);
      expect(res.status, p).toBe(401);
      expect(res.json()).toEqual({ code: 'LAN_TOKEN_INVALID' });
      expect(res.text).not.toMatch(/Học lái|S06|S07|frameBase|hoc-lai-o-to/);
    }
  });

  it('frame: thiếu/sai token trả 401 LAN_TOKEN_INVALID, không lộ nội dung file', async () => {
    const e = await enableLan(h);
    const frameBase = await frameBaseOf(e);
    const origin = new URL(frameBase).origin;
    for (const p of [
      `/__lan/sai-token/${WS}/${PROJECT}/screens/S07/index.html`,
      `/__lan//${WS}/${PROJECT}/screens/S07/index.html`,
      `/__lan/${e.token}x/${WS}/${PROJECT}/system/tokens.css`,
    ]) {
      const res = await request(`${origin}${p}`);
      expect(res.status, p).toBe(401);
      expect(res.json()).toEqual({ code: 'LAN_TOKEN_INVALID' });
      expect(res.text).not.toMatch(/Chi tiết|--color/);
    }
  });

  it('token đúng nhưng ws/p trong path frame khác project của token trả 404', async () => {
    const e = await enableLan(h);
    const origin = new URL(await frameBaseOf(e)).origin;
    for (const p of [
      `/__lan/${e.token}/${WS}/${OTHER_PROJECT}/screens/S01/index.html`,
      `/__lan/${e.token}/khac/${PROJECT}/screens/S07/index.html`,
    ]) {
      const res = await request(`${origin}${p}`);
      expect(res.status, p).toBe(404);
      expect(res.text).not.toContain('khac</body>');
    }
  });
});

describe('AC5: hết hạn và tắt', () => {
  it('tiến clock 2 giờ (timer chưa chạy) thì prototype và frame trả LAN_LINK_EXPIRED', async () => {
    const e = await enableLan(h);
    const frameBase = await frameBaseOf(e);
    h.clock.now = T0 + TWO_HOURS;
    expect(h.timer.pending.size).toBe(1);

    const proto = await getPrototype(e.appOrigin, e.token);
    expect(proto.status).toBe(401);
    expect(proto.json()).toEqual({ code: 'LAN_LINK_EXPIRED' });
    const frame = await request(`${frameBase}screens/S07/index.html`);
    expect(frame.status).toBe(401);
    expect(frame.json()).toEqual({ code: 'LAN_LINK_EXPIRED' });
  });

  it('timer tự tắt đến hạn: đóng listener LAN (kết nối bị từ chối) và GET /api/lan enabled:false', async () => {
    const e = await enableLan(h);
    const frameBase = await frameBaseOf(e);
    h.clock.now = T0 + TWO_HOURS;
    h.timer.fireAll();
    await vi.waitFor(async () => {
      expect(await isRefused(`${e.appOrigin}/api/lan/prototype?token=${e.token}`)).toBe(true);
    });
    expect(await isRefused(`${frameBase}screens/S07/index.html`)).toBe(true);
    expect((await request(`${h.local}/api/lan`)).json()).toEqual({ enabled: false });
  });

  it('DELETE /api/lan đóng listener LAN ngay', async () => {
    const e = await enableLan(h);
    const frameBase = await frameBaseOf(e);
    const res = await request(`${h.local}/api/lan`, { method: 'DELETE' });
    expect(res.status).toBe(200);
    expect(res.json()).toEqual({ enabled: false });
    expect(await isRefused(`${e.appOrigin}/api/lan/prototype?token=${e.token}`)).toBe(true);
    expect(await isRefused(`${frameBase}screens/S07/index.html`)).toBe(true);
    expect(h.timer.pending.size).toBe(0);
    expect((await request(`${h.local}/api/lan`)).json()).toEqual({ enabled: false });
  });

  it('token của phiên đã tắt dùng trên phiên mới trả LAN_LINK_EXPIRED, token lạ trả LAN_TOKEN_INVALID', async () => {
    const old = await enableLan(h);
    await request(`${h.local}/api/lan`, { method: 'DELETE' });
    const fresh = await enableLan(h);
    const frameOrigin = new URL(await frameBaseOf(fresh)).origin;

    const expired = await getPrototype(fresh.appOrigin, old.token);
    expect(expired.status).toBe(401);
    expect(expired.json()).toEqual({ code: 'LAN_LINK_EXPIRED' });
    const expiredFrame = await request(`${frameOrigin}/__lan/${old.token}/${WS}/${PROJECT}/screens/S07/index.html`);
    expect(expiredFrame.status).toBe(401);
    expect(expiredFrame.json()).toEqual({ code: 'LAN_LINK_EXPIRED' });

    const stranger = await getPrototype(fresh.appOrigin, 'Zm9vYmFyYmF6cXV4cXV1eGZvb2Jhcg');
    expect(stranger.status).toBe(401);
    expect(stranger.json()).toEqual({ code: 'LAN_TOKEN_INVALID' });
  });

  it('token hết hạn do timer, dùng trên phiên mới trả LAN_LINK_EXPIRED', async () => {
    const old = await enableLan(h);
    h.clock.now = T0 + TWO_HOURS;
    h.timer.fireAll();
    await vi.waitFor(async () => expect(await isRefused(old.url)).toBe(true));
    const fresh = await enableLan(h);
    const res = await getPrototype(fresh.appOrigin, old.token);
    expect(res.json()).toEqual({ code: 'LAN_LINK_EXPIRED' });
  });
});

describe('AC6: chỉ đọc qua LAN', () => {
  it('method khác GET/HEAD trả 405 trên listener app và frame', async () => {
    const e = await enableLan(h);
    const frameBase = await frameBaseOf(e);
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
      const app = await request(`${e.appOrigin}/api/lan/prototype?token=${e.token}`, { method });
      expect(app.status, `app ${method}`).toBe(405);
      const shell = await request(e.url, { method });
      expect(shell.status, `shell ${method}`).toBe(405);
      const frame = await request(`${frameBase}screens/S07/index.html`, { method });
      expect(frame.status, `frame ${method}`).toBe(405);
    }
  });

  it('/api/workspaces, POST/DELETE /api/lan, comments, snapshots trả 404', async () => {
    const e = await enableLan(h);
    const cases: [string, string][] = [
      ['GET', '/api/workspaces'],
      ['GET', `/api/workspaces/${WS}/projects`],
      ['GET', '/api/lan'],
      ['POST', '/api/lan'],
      ['DELETE', '/api/lan'],
      ['GET', `/api/workspaces/${WS}/projects/${PROJECT}/comments`],
      ['POST', `/api/workspaces/${WS}/projects/${PROJECT}/comments`],
      ['GET', `/api/workspaces/${WS}/projects/${PROJECT}/snapshots`],
      ['POST', `/api/workspaces/${WS}/projects/${PROJECT}/snapshots`],
    ];
    for (const [method, p] of cases) {
      const res = await request(`${e.appOrigin}${p}?token=${e.token}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: method === 'POST' ? JSON.stringify({ workspace: WS, project: PROJECT }) : undefined,
      });
      expect(res.status, `${method} ${p}`).toBe(404);
    }
    // POST /api/lan qua LAN không được tạo phiên mới.
    expect((await getPrototype(e.appOrigin, e.token)).status).toBe(200);
  });

  it('nâng cấp WebSocket trả 404 trên listener app và frame', async () => {
    const e = await enableLan(h);
    const frameBase = await frameBaseOf(e);
    expect((await upgradeStatus(`${e.appOrigin}/ws?token=${e.token}`)).status).toBe(404);
    expect((await upgradeStatus(`${e.appOrigin}/api/lan/prototype?token=${e.token}`)).status).toBe(404);
    expect((await upgradeStatus(`${frameBase}screens/S07/index.html`)).status).toBe(404);
  });

  it('path traversal trên route frame trả 404 và không đọc được file ngoài project', async () => {
    const e = await enableLan(h);
    const frameBase = await frameBaseOf(e);
    const { origin } = new URL(frameBase);
    const base = `/__lan/${e.token}/${WS}/${PROJECT}`;
    const secretPath = path.join(h.home, 'secret.txt');
    for (const raw of [
      `${base}/../secret.txt`,
      `${base}/../../secret.txt`,
      `${base}/../../../../secret.txt`,
      `${base}/%2e%2e/secret.txt`,
      `${base}/%2E%2E/%2e%2e/secret.txt`,
      `${base}/screens/%2e%2e/%2e%2e/%2e%2e/secret.txt`,
      `${base}/..%2f..%2fsecret.txt`,
      `${base}/%2e%2e%2f%2e%2e%2fsecret.txt`,
      `${base}/..%5c..%5csecret.txt`,
      `${base}/${encodeURIComponent(secretPath)}`,
      `${base}/${secretPath}`,
      `${base}//etc/passwd`,
      `${base}/%2fetc%2fpasswd`,
      `/__lan/${e.token}/${WS}/${PROJECT}/../${OTHER_PROJECT}/project.json`,
      `/__lan/${e.token}/${WS}/%2e%2e/${PROJECT}/project.json`,
      `/__lan/${e.token}/../secret.txt`,
    ]) {
      const res = await request(origin, { rawPath: raw });
      expect(res.status, raw).toBe(404);
      expect(res.text, raw).not.toContain(SECRET);
      expect(res.text, raw).not.toContain('root:');
    }
  });

  it('path traversal trên listener app (asset tĩnh) trả 404', async () => {
    const e = await enableLan(h);
    for (const raw of ['/../secret.txt', '/%2e%2e/secret.txt', '/%2e%2e/%2e%2e/secret.txt', '//etc/passwd']) {
      const res = await request(e.appOrigin, { rawPath: raw });
      expect(res.status, raw).toBe(404);
      expect(res.text).not.toContain(SECRET);
    }
  });

  it('endpoint điều khiển /api/lan chỉ có trên listener 127.0.0.1', async () => {
    const e = await enableLan(h);
    expect((await request(`${h.local}/api/lan`)).status).toBe(200);
    expect((await request(`${e.appOrigin}/api/lan`)).status).toBe(404);
    // Listener cục bộ không phục vụ prototype LAN.
    expect((await request(`${h.local}/api/lan/prototype?token=${e.token}`)).status).toBe(404);
  });
});

describe('AC7: header bảo mật', () => {
  it('mọi response trên listener LAN có Cache-Control, Referrer-Policy, nosniff và CSP', async () => {
    const e = await enableLan(h);
    const frameBase = await frameBaseOf(e);
    const frameOrigin = new URL(frameBase).origin;
    const appResponses = [
      await getPrototype(e.appOrigin, e.token),
      await getPrototype(e.appOrigin, 'sai'),
      await request(e.url),
      await request(`${e.appOrigin}/api/workspaces`),
      await request(`${e.appOrigin}/khong-co.js`),
      await request(`${e.appOrigin}/api/lan/prototype?token=${e.token}`, { method: 'POST' }),
      await request(`${e.appOrigin}/api/lan/prototype?token=${e.token}`, { method: 'HEAD' }),
    ];
    for (const res of appResponses) {
      expectSecurityHeaders(res);
      const csp = cspDirectives(res.headers['content-security-policy'] as string);
      expect(csp.get('frame-src')).toEqual([frameOrigin]);
    }

    const frameResponses = [
      await request(`${frameBase}screens/S07/index.html`),
      await request(`${frameBase}system/tokens.css`),
      await request(`${frameBase}khong-co.html`),
      await request(`${frameOrigin}${RUNTIME_ROUTE}`),
      await request(`${frameOrigin}/__lan/sai/${WS}/${PROJECT}/screens/S07/index.html`),
      await request(`${frameBase}screens/S07/index.html`, { method: 'PUT' }),
      await request(frameOrigin, { rawPath: `/__lan/${e.token}/${WS}/${PROJECT}/../secret.txt` }),
    ];
    for (const res of frameResponses) {
      expectSecurityHeaders(res);
      expect(res.headers['content-security-policy']).toBe(FRAME_CSP_DOCS);
    }

    h.clock.now = T0 + TWO_HOURS;
    expectSecurityHeaders(await getPrototype(e.appOrigin, e.token));
  });

  it('response từ chối nâng cấp WebSocket cũng có header bảo mật', async () => {
    const e = await enableLan(h);
    const frameBase = await frameBaseOf(e);
    expectSecurityHeaders(await upgradeStatus(`${e.appOrigin}/ws`));
    expectSecurityHeaders(await upgradeStatus(`${frameBase}screens/S07/index.html`));
  });

  it('log server không in token đầy đủ', async () => {
    const e = await enableLan(h);
    const frameBase = await frameBaseOf(e);
    await request(`${frameBase}screens/S07/index.html`);
    await request(`${frameBase}system/tokens.css`);
    await request(e.url);
    await request(`${h.local}/api/lan`);
    await request(`${h.local}/api/lan?token=${e.token}`);
    await request(`${e.appOrigin}/api/lan/prototype?token=${e.token}`, { method: 'POST' });
    h.clock.now = T0 + TWO_HOURS;
    await getPrototype(e.appOrigin, e.token);
    await request(`${h.local}/api/lan`, { method: 'DELETE' });

    expect(h.logs.some((l) => l.startsWith('[lan:app]'))).toBe(true);
    expect(h.logs.some((l) => l.startsWith('[lan:frame]'))).toBe(true);
    const all = h.logs.join('\n');
    expect(all).not.toContain(e.token);
    expect(all).not.toContain(e.token.slice(0, 5));
    expect(all).toContain(`${e.token.slice(0, 4)}…`);
  });
});
