import { mkdir, readFile, writeFile } from 'node:fs/promises';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { injectRuntime, RUNTIME_ROUTE } from '@studio/frame-runtime';
import { FRAME_CSP } from '../src/common/security.js';
import { DEFAULT_APP_PORT, DEFAULT_FRAME_PORT } from '../src/main.js';
import WebSocket from 'ws';
import { vi as viText } from '../../web/src/i18n/vi.js';
import { LAN_PAGE_TEXT } from '../src/lan/lan-page.js';
import { systemTimer } from '../src/lan/lan-server.js';
import {
  enableLan,
  FIXTURE_HOME,
  frameBaseOf,
  getPrototype,
  isRefused,
  openLink,
  OTHER_PROJECT,
  postJson,
  PROJECT,
  request,
  SECRET,
  startHarness,
  T0,
  TWO_HOURS,
  upgradeStatus,
  withCookie,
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

/** Opens the phone WebSocket of the LAN app listener with the session cookie and collects its messages. */
async function openSocket(e: { appOrigin: string; cookie: string }) {
  const ws = new WebSocket(`${e.appOrigin.replace('http', 'ws')}/api/lan/events`, { headers: { Cookie: e.cookie } });
  const messages: unknown[] = [];
  ws.on('message', (data) => messages.push(JSON.parse(String(data))));
  const closed = new Promise<void>((resolve) => ws.on('close', () => resolve()));
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  return { ws, messages, closed };
}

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
    expect(res.json()).toMatchObject({ enabled: false });
    expect((res.json() as { addresses: string[] }).addresses[0]).toBe('127.0.0.1');
  });
});

describe('AC2: bật LAN', () => {
  it('POST /api/lan {project, host?} trả {enabled, project, host, url /m/…?t=, qrSvg, expiresAt}, token 32 byte base64url', async () => {
    const res = await postJson(`${h.local}/api/lan`, { project: `${WS}/${PROJECT}` });
    expect(res.status).toBe(200);
    const body = res.json() as { enabled: boolean; project: string; host: string; url: string; qrSvg: string; expiresAt: string };
    expect(Object.keys(body).sort()).toEqual(['enabled', 'expiresAt', 'host', 'project', 'qrSvg', 'url']);
    expect(body).toMatchObject({ enabled: true, project: `${WS}/${PROJECT}`, host: '127.0.0.1' });
    const m = /^http:\/\/127\.0\.0\.1:(\d+)\/m\/starnest\/hoc-lai-o-to\?t=([A-Za-z0-9_-]+)$/.exec(body.url);
    expect(m).not.toBeNull();
    const token = m![2]!;
    expect(Buffer.from(token, 'base64url').length).toBe(32);
    // QR SVG from lean-qr: white background (quiet zone) and black modules.
    expect(body.qrSvg).toMatch(/^<svg [^>]*viewBox="-4 -4 /);
    expect(body.qrSvg).toContain('fill="white"');
    expect(body.qrSvg).toContain('fill="black"');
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
    expect(status.json()).toMatchObject(body);
  });

  it('host phải thuộc danh sách IP LAN hoặc trùng STUDIO_LAN_HOST, sai thì 400 LAN_HOST_INVALID', async () => {
    await h.close();
    h = await startHarness({
      host: undefined,
      networkInterfaces: () => ({
        en0: [{ address: '10.9.9.9', netmask: '255.0.0.0', family: 'IPv4', mac: '', internal: false, cidr: null }],
      }),
    });
    const list = (await request(`${h.local}/api/lan`)).json() as { addresses: string[] };
    expect(list.addresses).toEqual(['10.9.9.9']);
    for (const host of ['192.168.99.99', '0.0.0.0', '']) {
      const res = await postJson(`${h.local}/api/lan`, { project: `${WS}/${PROJECT}`, host });
      expect(res.status, host).toBe(400);
      expect(res.json()).toEqual({ code: 'LAN_HOST_INVALID' });
    }
    expect((await request(`${h.local}/api/lan`)).json()).toMatchObject({ enabled: false });
  });

  it('host trùng STUDIO_LAN_HOST thì bật trên đúng IP đó', async () => {
    const e = await enableLan(h, PROJECT, '127.0.0.1');
    expect(e.body.host).toBe('127.0.0.1');
    expect(new URL(e.url).hostname).toBe('127.0.0.1');
  });

  it('bật hai lần cho hai token khác nhau, token cũ chuyển LAN_LINK_EXPIRED', async () => {
    const first = await enableLan(h);
    const second = await enableLan(h);
    expect(second.token).not.toBe(first.token);
    expect(h.timer.pending.size).toBe(1);

    const old = await getPrototype(second.appOrigin, first.cookie);
    expect(old.status).toBe(401);
    expect(old.json()).toEqual({ code: 'LAN_LINK_EXPIRED' });
    const oldLink = await openLink(first.url.replace(first.appOrigin, second.appOrigin));
    expect(oldLink.res.status).toBe(401);
    expect(oldLink.res.text).toContain('LAN_LINK_EXPIRED');
    expect((await getPrototype(second.appOrigin, second.cookie)).status).toBe(200);
  });

  it('project không tồn tại trả 404 PROJECT_NOT_FOUND', async () => {
    for (const body of [
      { project: `${WS}/khong-co` },
      { project: `khong-co/${PROJECT}` },
      { project: `${WS}/../../..` },
      { workspace: WS, project: PROJECT },
      {},
    ]) {
      const res = await postJson(`${h.local}/api/lan`, body);
      expect(res.status).toBe(404);
      expect(res.json()).toEqual({ code: 'PROJECT_NOT_FOUND' });
    }
    expect((await request(`${h.local}/api/lan`)).json()).toMatchObject({ enabled: false });
  });

  it('không có mạng LAN trả 503 LAN_NO_NETWORK', async () => {
    await h.close();
    h = await startHarness({
      host: undefined,
      networkInterfaces: () => ({
        lo0: [{ address: '127.0.0.1', netmask: '255.0.0.0', family: 'IPv4', mac: '', internal: true, cidr: null }],
      }),
    });
    const res = await postJson(`${h.local}/api/lan`, { project: `${WS}/${PROJECT}` });
    expect(res.status).toBe(503);
    expect(res.json()).toEqual({ code: 'LAN_NO_NETWORK' });
    expect((await request(`${h.local}/api/lan`)).json()).toEqual({ enabled: false, addresses: [] });
  });

  it('từ chối bind wildcard 0.0.0.0 / ::', async () => {
    for (const lanHost of ['0.0.0.0', '::']) {
      await h.close();
      listenSpy.mockClear();
      h = await startHarness({ host: lanHost });
      const res = await postJson(`${h.local}/api/lan`, { project: `${WS}/${PROJECT}` });
      expect(res.status).toBe(503);
      expect(res.json()).toEqual({ code: 'LAN_NO_NETWORK' });
      for (const s of listeners()) expect((s.address() as AddressInfo | null)?.address).not.toBe(lanHost);
    }
  });
});

describe('AC3: token hợp lệ', () => {
  it('GET /api/lan/prototype trả project, startFrame, frames, flows, frameBase', async () => {
    const e = await enableLan(h);
    const res = await getPrototype(e.appOrigin, e.cookie);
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
    expect(frameBase).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/__lan\/starnest\/hoc-lai-o-to\/$/);
    expect(res.text).not.toContain(e.token);
    expect(new URL(frameBase).port).not.toBe(new URL(e.appOrigin).port);
  });

  it('frame S07 trả HTML với CSP đúng chuỗi docs, script điều hướng đã chèn, file đĩa không bị sửa', async () => {
    const e = await enableLan(h);
    const frameBase = await frameBaseOf(e);
    const before = await readFile(path.join(h.home, S07), 'utf8');

    const res = await request(`${frameBase}screens/S07/index.html`, withCookie(e.cookie));
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/html/);
    expect(res.headers['content-security-policy']).toBe(FRAME_CSP_DOCS);
    expect(FRAME_CSP).toBe(FRAME_CSP_DOCS);
    expect(res.text).toContain(`<script src="${RUNTIME_ROUTE}" data-mode="canvas"></script></body>`);
    expect(res.text).toBe(injectRuntime(before, undefined));

    expect(await readFile(path.join(h.home, S07), 'utf8')).toBe(before);
    expect(before).not.toContain('<script');

    const nav = await request(new URL(RUNTIME_ROUTE, frameBase).href, withCookie(e.cookie));
    expect(nav.status).toBe(200);
    expect(nav.headers['content-type']).toMatch(/javascript/);
    expect(nav.text).not.toContain(e.token);
  });

  it('CSS tương đối ../../system/tokens.css tải được', async () => {
    const e = await enableLan(h);
    const frameBase = await frameBaseOf(e);
    const cssUrl = new URL('../../system/tokens.css', `${frameBase}screens/S07/index.html`).href;
    expect(cssUrl).toBe(`${frameBase}system/tokens.css`);
    const res = await request(cssUrl, withCookie(e.cookie));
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
    for (const rel of ['comments/01J.json', 'reviews/round-01/snapshots/S07.png', 'brief.md', 'project.json', 'flows/flows.json']) {
      const res = await request(`${frameBase}${rel}`, withCookie(e.cookie));
      expect(res.status, rel).toBe(404);
      expect(res.text).not.toContain(SECRET);
    }
    expect((await request(`${frameBase}screens/S07/index.html`, withCookie(e.cookie))).status).toBe(200);
  });

  it('HEAD prototype trả 200 không có body', async () => {
    const e = await enableLan(h);
    const res = await request(`${e.appOrigin}/api/lan/prototype`, withCookie(e.cookie, { method: 'HEAD' }));
    expect(res.status).toBe(200);
    expect(res.text).toBe('');
  });

  it('vỏ app /m/<ws>/<p> (có cookie) không chứa dữ liệu project hay token', async () => {
    const e = await enableLan(h);
    const res = await request(`${e.appOrigin}/m/${WS}/${PROJECT}`, withCookie(e.cookie));
    expect(res.status).toBe(200);
    expect(res.text).toContain('id="root"');
    expect(res.text).not.toContain('Học lái');
    expect(res.text).not.toContain(e.token);
  });
});

describe('AC9: cookie phiên', () => {
  it('token đúng: 303 về URL không còn ?t=, Set-Cookie HttpOnly; SameSite=Lax; Path=/ (không Secure), id ngẫu nhiên', async () => {
    const e = await enableLan(h);
    const first = await openLink(e.url);
    expect(first.res.status).toBe(303);
    expect(first.res.headers.location).toBe(`/m/${WS}/${PROJECT}`);
    const setCookie = first.res.headers['set-cookie']![0]!;
    const [pair, ...attrs] = setCookie.split(';').map((a) => a.trim());
    expect(attrs.sort()).toEqual(['HttpOnly', 'Path=/', 'SameSite=Lax']);
    expect(setCookie).not.toMatch(/secure/i);
    const id = pair!.split('=')[1]!;
    expect(id).toMatch(/^[\w-]{43}$/);
    expect(id).not.toBe(e.token);
    // Each opening gets its own id; both stay valid.
    const second = await openLink(e.url);
    expect(second.cookie).not.toBe(first.cookie);
    expect((await getPrototype(e.appOrigin, first.cookie)).status).toBe(200);
    expect((await getPrototype(e.appOrigin, second.cookie)).status).toBe(200);
    expect(first.res.headers['referrer-policy']).toBe('no-referrer');
    expect(first.res.headers['cache-control']).toBe('no-store');
  });

  it('thiếu t, t rỗng hay t sai: 401 trang HTML tiếng Việt "Link không hợp lệ", không đặt cookie', async () => {
    const e = await enableLan(h);
    const wrong = `${e.token.slice(0, -2)}${e.token.endsWith('AA') ? 'BB' : 'AA'}`;
    for (const q of ['', '?t=', `?t=${wrong}`, '?t=abc', `?token=${e.token}`]) {
      const res = await request(`${e.appOrigin}/m/${WS}/${PROJECT}${q}`);
      expect(res.status, q).toBe(401);
      expect(res.headers['content-type']).toMatch(/^text\/html/);
      expect(res.headers['set-cookie']).toBeUndefined();
      expect(res.text).toContain('<html lang="vi"');
      expect(res.text).toContain(LAN_PAGE_TEXT.invalidTitle);
      expect(res.text).toContain('LAN_TOKEN_INVALID');
      expect(res.text).not.toMatch(/S06|S07|frameBase|Học lái/);
      expectSecurityHeaders(res);
    }
  });

  it('chữ trên trang lỗi trùng vi.phone của web', () => {
    for (const key of Object.keys(LAN_PAGE_TEXT) as (keyof typeof LAN_PAGE_TEXT)[]) {
      expect(LAN_PAGE_TEXT[key]).toEqual(viText.phone[key]);
    }
  });

  it('không có cookie hợp lệ thì shell, asset tĩnh, API, frame, runtime đều 401', async () => {
    const e = await enableLan(h);
    const frameBase = await frameBaseOf(e);
    const frameOrigin = new URL(frameBase).origin;
    for (const cookie of [undefined, 'studio_lan=', 'studio_lan=sai', `studio_lan=${e.token}`]) {
      const init = cookie ? withCookie(cookie) : {};
      for (const url of [
        `${e.appOrigin}/m/${WS}/${PROJECT}`,
        `${e.appOrigin}/index.html`,
        `${e.appOrigin}/khong-co.js`,
        `${e.appOrigin}/api/lan/prototype`,
        `${e.appOrigin}/api/lan/prototype?token=${e.token}`,
        `${frameBase}screens/S07/index.html`,
        `${frameBase}system/tokens.css`,
        `${frameOrigin}${RUNTIME_ROUTE}`,
      ]) {
        const res = await request(url, init);
        expect(res.status, `${cookie} ${url}`).toBe(401);
        expect(res.text).not.toMatch(/Chi tiết|--color|frameBase/);
      }
      expect((await upgradeStatus(`${e.appOrigin}/api/lan/events`, cookie ? { Cookie: cookie } : {})).status).toBe(401);
    }
  });

  it('đường dẫn của project khác: 403 trên shell và frame', async () => {
    const e = await enableLan(h);
    const frameOrigin = new URL(await frameBaseOf(e)).origin;
    expect((await request(`${e.appOrigin}/m/${WS}/${OTHER_PROJECT}?t=${e.token}`)).status).toBe(403);
    expect((await request(`${e.appOrigin}/m/${WS}/${OTHER_PROJECT}`, withCookie(e.cookie))).status).toBe(403);
    for (const p of [`/__lan/${WS}/${OTHER_PROJECT}/screens/S01/index.html`, `/__lan/khac/${PROJECT}/screens/S07/index.html`]) {
      const res = await request(`${frameOrigin}${p}`, withCookie(e.cookie));
      expect(res.status, p).toBe(403);
      expect(res.text).not.toContain('khac</body>');
    }
  });
});

describe('AC5: hết hạn và tắt', () => {
  it('tiến clock 2 giờ (timer chưa chạy) thì cookie, link, frame và WS đều bị từ chối', async () => {
    const e = await enableLan(h);
    const frameBase = await frameBaseOf(e);
    h.clock.now = T0 + TWO_HOURS;
    expect(h.timer.pending.size).toBe(1);

    const proto = await getPrototype(e.appOrigin, e.cookie);
    expect(proto.status).toBe(401);
    expect(proto.json()).toEqual({ code: 'LAN_LINK_EXPIRED' });
    const frame = await request(`${frameBase}screens/S07/index.html`, withCookie(e.cookie));
    expect(frame.status).toBe(401);
    expect(frame.json()).toEqual({ code: 'LAN_LINK_EXPIRED' });
    const link = await openLink(e.url);
    expect(link.res.status).toBe(401);
    expect(link.res.text).toContain(LAN_PAGE_TEXT.expiredTitle);
    expect((await upgradeStatus(`${e.appOrigin}/api/lan/events`, { Cookie: e.cookie })).status).toBe(401);
  });

  it('timer tự tắt đến hạn: đóng listener LAN (kết nối bị từ chối) và GET /api/lan enabled:false', async () => {
    const e = await enableLan(h);
    const frameBase = await frameBaseOf(e);
    h.clock.now = T0 + TWO_HOURS;
    h.timer.fireAll();
    await vi.waitFor(async () => {
      expect(await isRefused(`${e.appOrigin}/api/lan/prototype`)).toBe(true);
    });
    expect(await isRefused(`${frameBase}screens/S07/index.html`)).toBe(true);
    expect((await request(`${h.local}/api/lan`)).json()).toMatchObject({ enabled: false });
  });

  it('DELETE /api/lan đóng listener LAN ngay', async () => {
    const e = await enableLan(h);
    const frameBase = await frameBaseOf(e);
    const res = await request(`${h.local}/api/lan`, { method: 'DELETE' });
    expect(res.status).toBe(200);
    expect(res.json()).toEqual({ enabled: false });
    expect(await isRefused(`${e.appOrigin}/api/lan/prototype`)).toBe(true);
    expect(await isRefused(`${frameBase}screens/S07/index.html`)).toBe(true);
    expect(h.timer.pending.size).toBe(0);
    expect((await request(`${h.local}/api/lan`)).json()).toMatchObject({ enabled: false });
  });

  it('token và cookie của phiên đã tắt dùng trên phiên mới đều 401 (LAN_LINK_EXPIRED), cookie lạ LAN_TOKEN_INVALID', async () => {
    const old = await enableLan(h);
    await request(`${h.local}/api/lan`, { method: 'DELETE' });
    const fresh = await enableLan(h);
    const frameOrigin = new URL(await frameBaseOf(fresh)).origin;

    const expired = await getPrototype(fresh.appOrigin, old.cookie);
    expect(expired.status).toBe(401);
    expect(expired.json()).toEqual({ code: 'LAN_LINK_EXPIRED' });
    const expiredFrame = await request(`${frameOrigin}/__lan/${WS}/${PROJECT}/screens/S07/index.html`, withCookie(old.cookie));
    expect(expiredFrame.status).toBe(401);
    expect(expiredFrame.json()).toEqual({ code: 'LAN_LINK_EXPIRED' });
    const oldLink = await openLink(old.url.replace(old.appOrigin, fresh.appOrigin));
    expect(oldLink.res.status).toBe(401);
    expect(oldLink.cookie).toBe('');
    expect((await upgradeStatus(`${fresh.appOrigin}/api/lan/events`, { Cookie: old.cookie })).status).toBe(401);

    const stranger = await getPrototype(fresh.appOrigin, 'studio_lan=Zm9vYmFyYmF6cXV4cXV1eGZvb2Jhcg');
    expect(stranger.status).toBe(401);
    expect(stranger.json()).toEqual({ code: 'LAN_TOKEN_INVALID' });
  });
});

describe('AC10: kênh WS LAN', () => {
  it('upgrade /api/lan/events cần cookie hợp lệ và Origin đúng; đường khác 404', async () => {
    const e = await enableLan(h);
    expect((await upgradeStatus(`${e.appOrigin}/api/lan/events`)).status).toBe(401);
    expect((await upgradeStatus(`${e.appOrigin}/api/lan/events`, { Cookie: e.cookie, Origin: 'http://evil.example' })).status).toBe(403);
    expect((await upgradeStatus(`${e.appOrigin}/api/lan/events`, { Cookie: e.cookie, Host: 'evil.example' })).status).toBe(403);
    expect((await upgradeStatus(`${e.appOrigin}/ws`, { Cookie: e.cookie })).status).toBe(404);
    expect((await upgradeStatus(`${e.appOrigin}/api/lan/events`, { Cookie: e.cookie, Origin: e.appOrigin })).status).toBe(101);
  });

  it('sửa file frame của project thì WS nhận frame.changed của đúng frame', async () => {
    const e = await enableLan(h);
    const socket = await openSocket(e);
    const file = path.join(h.home, S07);
    await writeFile(file, (await readFile(file, 'utf8')).replace('</body>', '<p>moi</p></body>'));
    await vi.waitFor(() => expect(socket.messages).toContainEqual(expect.objectContaining({ type: 'frame.changed', frame: 'S07' })), {
      timeout: 5000,
    });
    // Another project's change is not forwarded.
    await writeFile(path.join(h.home, 'workspaces', WS, 'projects', OTHER_PROJECT, 'screens', 'S01', 'index.html'), '<html><body>doi</body></html>');
    await new Promise((r) => setTimeout(r, 500));
    expect(socket.messages.every((m) => (m as { frame?: string }).frame !== 'S01')).toBe(true);
    socket.ws.terminate();
  });

  it('DELETE /api/lan: client WS nhận lan.closed {reason:"off"} rồi bị đóng; cổng LAN không còn nghe', async () => {
    const e = await enableLan(h);
    const socket = await openSocket(e);
    await request(`${h.local}/api/lan`, { method: 'DELETE' });
    await socket.closed;
    expect(socket.messages).toEqual([{ type: 'lan.closed', reason: 'off' }]);
    expect(await isRefused(`${e.appOrigin}/api/lan/prototype`)).toBe(true);
  });

  it('TTL ngắn (ttlMs qua LanOptions, timer thật): WS nhận lan.closed {reason:"expired"}, phiên bị xoá, cổng đóng, bật lại thì link và cookie cũ 401', async () => {
    await h.close();
    h = await startHarness({ ttlMs: 400, now: Date.now, timer: systemTimer });
    const e = await enableLan(h);
    expect(Date.parse(e.expiresAt) - Date.now()).toBeLessThanOrEqual(400);
    const socket = await openSocket(e);
    await socket.closed;
    expect(socket.messages).toEqual([{ type: 'lan.closed', reason: 'expired' }]);
    await vi.waitFor(async () => expect(await isRefused(`${e.appOrigin}/api/lan/prototype`)).toBe(true));
    expect((await request(`${h.local}/api/lan`)).json()).toMatchObject({ enabled: false });

    const fresh = await enableLan(h);
    expect((await getPrototype(fresh.appOrigin, e.cookie)).status).toBe(401);
    expect((await openLink(e.url.replace(e.appOrigin, fresh.appOrigin))).res.status).toBe(401);
    expect((await getPrototype(fresh.appOrigin, fresh.cookie)).status).toBe(200);
  });

  it('bật lại khi đang bật: client WS cũ nhận lan.closed {reason:"off"}', async () => {
    const e = await enableLan(h);
    const socket = await openSocket(e);
    await enableLan(h);
    await socket.closed;
    expect(socket.messages).toEqual([{ type: 'lan.closed', reason: 'off' }]);
  });
});

describe('AC6: chỉ đọc qua LAN', () => {
  it('method khác GET/HEAD trả 405 trên listener app và frame', async () => {
    const e = await enableLan(h);
    const frameBase = await frameBaseOf(e);
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
      const app = await request(`${e.appOrigin}/api/lan/prototype`, withCookie(e.cookie, { method }));
      expect(app.status, `app ${method}`).toBe(405);
      const shell = await request(e.url, withCookie(e.cookie, { method }));
      expect(shell.status, `shell ${method}`).toBe(405);
      const frame = await request(`${frameBase}screens/S07/index.html`, withCookie(e.cookie, { method }));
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
      const res = await request(
        `${e.appOrigin}${p}`,
        withCookie(e.cookie, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: method === 'POST' ? JSON.stringify({ project: `${WS}/${PROJECT}` }) : undefined,
        }),
      );
      expect(res.status, `${method} ${p}`).toBe(404);
    }
    // POST /api/lan qua LAN không được tạo phiên mới.
    expect((await getPrototype(e.appOrigin, e.cookie)).status).toBe(200);
  });

  it('nâng cấp WebSocket ngoài /api/lan/events trả 404 trên listener app và frame', async () => {
    const e = await enableLan(h);
    const frameBase = await frameBaseOf(e);
    expect((await upgradeStatus(`${e.appOrigin}/ws`, { Cookie: e.cookie })).status).toBe(404);
    expect((await upgradeStatus(`${e.appOrigin}/api/lan/prototype`, { Cookie: e.cookie })).status).toBe(404);
    expect((await upgradeStatus(`${frameBase}screens/S07/index.html`, { Cookie: e.cookie })).status).toBe(404);
  });

  it('path traversal trên route frame trả 404 và không đọc được file ngoài project', async () => {
    const e = await enableLan(h);
    const frameBase = await frameBaseOf(e);
    const { origin } = new URL(frameBase);
    const base = `/__lan/${WS}/${PROJECT}`;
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
      `/__lan/${WS}/%2e%2e/${PROJECT}/project.json`,
      `/__lan/../secret.txt`,
    ]) {
      const res = await request(origin, withCookie(e.cookie, { rawPath: raw }));
      expect(res.status, raw).toBe(404);
      expect(res.text, raw).not.toContain(SECRET);
      expect(res.text, raw).not.toContain('root:');
    }
    // `../<other project>` resolves to another project folder: forbidden.
    const other = await request(origin, withCookie(e.cookie, { rawPath: `/__lan/${WS}/${PROJECT}/../${OTHER_PROJECT}/project.json` }));
    expect([403, 404]).toContain(other.status);
    expect(other.text).not.toContain('Dự án khác');
  });

  it('path traversal trên listener app (asset tĩnh) trả 404', async () => {
    const e = await enableLan(h);
    for (const raw of ['/../secret.txt', '/%2e%2e/secret.txt', '/%2e%2e/%2e%2e/secret.txt', '//etc/passwd']) {
      const res = await request(e.appOrigin, withCookie(e.cookie, { rawPath: raw }));
      expect(res.status, raw).toBe(404);
      expect(res.text).not.toContain(SECRET);
    }
  });

  it('endpoint điều khiển /api/lan chỉ có trên listener 127.0.0.1', async () => {
    const e = await enableLan(h);
    expect((await request(`${h.local}/api/lan`)).status).toBe(200);
    expect((await request(`${e.appOrigin}/api/lan`, withCookie(e.cookie))).status).toBe(404);
    // Listener cục bộ không phục vụ prototype LAN.
    expect((await request(`${h.local}/api/lan/prototype`, withCookie(e.cookie))).status).toBe(404);
  });
});

describe('AC7: Host của listener LAN', () => {
  it('Host khác <ip>:<cổng> (DNS rebinding) trả 403 trên listener app và frame, kèm header bảo mật', async () => {
    const e = await enableLan(h);
    const frameBase = await frameBaseOf(e);
    const frameUrl = new URL(`${frameBase}screens/S07/index.html`);
    for (const url of [`${e.appOrigin}/api/lan/prototype`, frameUrl.href]) {
      for (const host of ['evil.example:80', `localhost:${new URL(url).port}`]) {
        const res = await request(url, withCookie(e.cookie, { headers: { Host: host } }));
        expect(res.status, `${url} Host ${host}`).toBe(403);
        expect(res.json()).toEqual({ code: 'HOST_NOT_ALLOWED' });
        expect(res.text).not.toContain(SECRET);
        expectSecurityHeaders(res);
      }
      expect((await request(url, withCookie(e.cookie))).status).toBe(200);
    }
  });
});

describe('AC7: header bảo mật', () => {
  it('mọi response trên listener LAN có Cache-Control, Referrer-Policy, nosniff và CSP', async () => {
    const e = await enableLan(h);
    const frameBase = await frameBaseOf(e);
    const frameOrigin = new URL(frameBase).origin;
    const appResponses = [
      await getPrototype(e.appOrigin, e.cookie),
      await getPrototype(e.appOrigin, 'studio_lan=sai'),
      await request(e.url),
      await request(`${e.appOrigin}/m/${WS}/${PROJECT}`, withCookie(e.cookie)),
      await request(`${e.appOrigin}/m/${WS}/${PROJECT}?t=sai`),
      await request(`${e.appOrigin}/api/workspaces`),
      await request(`${e.appOrigin}/khong-co.js`, withCookie(e.cookie)),
      await request(`${e.appOrigin}/api/lan/prototype`, withCookie(e.cookie, { method: 'POST' })),
      await request(`${e.appOrigin}/api/lan/prototype`, withCookie(e.cookie, { method: 'HEAD' })),
    ];
    for (const res of appResponses) {
      expectSecurityHeaders(res);
      const csp = cspDirectives(res.headers['content-security-policy'] as string);
      expect(csp.get('frame-src')).toEqual([frameOrigin]);
      expect(csp.get('connect-src')).toEqual(["'self'", e.appOrigin.replace('http', 'ws')]);
    }

    const frameResponses = [
      await request(`${frameBase}screens/S07/index.html`, withCookie(e.cookie)),
      await request(`${frameBase}system/tokens.css`, withCookie(e.cookie)),
      await request(`${frameBase}khong-co.html`, withCookie(e.cookie)),
      await request(`${frameOrigin}${RUNTIME_ROUTE}`, withCookie(e.cookie)),
      await request(`${frameBase}screens/S07/index.html`),
      await request(`${frameBase}screens/S07/index.html`, withCookie(e.cookie, { method: 'PUT' })),
      await request(frameOrigin, withCookie(e.cookie, { rawPath: `/__lan/${WS}/${PROJECT}/../secret.txt` })),
    ];
    for (const res of frameResponses) {
      expectSecurityHeaders(res);
      expect(res.headers['content-security-policy']).toBe(FRAME_CSP_DOCS);
    }

    h.clock.now = T0 + TWO_HOURS;
    expectSecurityHeaders(await getPrototype(e.appOrigin, e.cookie));
  });

  it('response từ chối nâng cấp WebSocket cũng có header bảo mật', async () => {
    const e = await enableLan(h);
    const frameBase = await frameBaseOf(e);
    expectSecurityHeaders(await upgradeStatus(`${e.appOrigin}/ws`));
    expectSecurityHeaders(await upgradeStatus(`${e.appOrigin}/api/lan/events`));
    expectSecurityHeaders(await upgradeStatus(`${frameBase}screens/S07/index.html`));
  });

  it('log server không in token đầy đủ', async () => {
    const e = await enableLan(h);
    const frameBase = await frameBaseOf(e);
    await request(`${frameBase}screens/S07/index.html`, withCookie(e.cookie));
    await request(e.url);
    await request(`${h.local}/api/lan`);
    await request(`${e.appOrigin}/m/${WS}/${PROJECT}?t=${e.token}`, { method: 'POST' });
    h.clock.now = T0 + TWO_HOURS;
    await request(e.url);
    await request(`${h.local}/api/lan`, { method: 'DELETE' });

    expect(h.logs.some((l) => l.startsWith('[lan:app]'))).toBe(true);
    expect(h.logs.some((l) => l.startsWith('[lan:frame]'))).toBe(true);
    const all = h.logs.join('\n');
    expect(all).not.toContain(e.token);
    expect(all).not.toContain(e.token.slice(0, 5));
    expect(all).toContain(`t=${e.token.slice(0, 4)}…`);
  });
});
