import type { RequestListener } from 'node:http';
import { fileURLToPath } from 'node:url';
import type { LanPrototypeResponse, LanStatusResponse, ServerEvent } from '@studio/contract';
import { generate } from 'lean-qr';
import { toSvgSource } from 'lean-qr/extras/svg';
import { readSessionCookie, sendJson, sendNotFound, sendTokenError, sessionCookie } from './lan-access.js';
import type { NetworkInterfaces } from './lan-address.js';
import { sendLanStatePage } from './lan-page.js';
import { loadProject, pickStartFrame, readFlows, readFrames } from './lan-project.js';
import { LanServer } from './lan-server.js';
import type { LanInfo, LanStatus, LanTimer } from './lan-server.js';
import { LanSessionStore } from './lan-session.js';
import type { Clock, LanSession } from './lan-session.js';
import { resolveInside, safeSegments, sendFile } from './lan-static.js';

const DEFAULT_WEB_DIST = fileURLToPath(new URL('../../../web/dist', import.meta.url));
export const DEFAULT_LAN_PORT = 4317;
export const DEFAULT_LAN_FRAME_PORT = 4318;

export interface LanOptions {
  /** LAN IP; when empty it is picked from the network interfaces. */
  host?: string;
  port?: number;
  framePort?: number;
  webDist?: string;
  now?: Clock;
  timer?: LanTimer;
  /** Session lifetime; 2 hours by default (shorter in tests). */
  ttlMs?: number;
  networkInterfaces?: () => NetworkInterfaces;
  defaultInterface?: () => string | undefined;
  log?: (line: string) => void;
}

/** Subscribes to Studio events (the core's `on`); returns the unsubscribe function. */
export type LanEventSource = (listener: (event: ServerEvent) => void) => () => void;

/** QR of the LAN link: black on white with a 4-module quiet zone. */
export const qrSvg = (url: string): string =>
  toSvgSource(generate(url), { on: 'black', off: 'white', pad: 4, xmlDeclaration: false });

/** Body of GET/POST /api/lan on the local listener. */
export const lanBody = (status: LanStatus | null): LanStatusResponse =>
  status
    ? {
        enabled: true,
        project: `${status.session.workspace}/${status.session.project}`,
        host: status.host,
        url: status.url,
        qrSvg: qrSvg(status.url),
        expiresAt: new Date(status.session.expiresAt).toISOString(),
      }
    : { enabled: false };

const decode = (segment: string): string | null => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
};

const isSessionProject = (session: LanSession, workspace: string | null, project: string | null) =>
  workspace === session.workspace && project === session.project;

function createLanAppListener(
  options: { home: string; webDist: string },
  sessions: LanSessionStore,
  getInfo: () => LanInfo,
): RequestListener {
  return async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://lan.invalid');
    const head = req.method === 'HEAD';
    const parts = url.pathname.split('/');

    // Phone shell /m/<ws>/<project>: the token in ?t= is exchanged once for the session cookie, then dropped from the URL.
    if (parts[1] === 'm' && parts.length === 4) {
      const workspace = decode(parts[2]!);
      const project = decode(parts[3]!);
      if (url.searchParams.has('t')) {
        const check = sessions.check(url.searchParams.get('t'));
        if (!check.ok) return sendLanStatePage(res, 401, check.code, options.webDist, head);
        if (!isSessionProject(check.session, workspace, project)) return sendJson(res, 403, { code: 'LAN_PROJECT_FORBIDDEN' }, head);
        const opened = sessions.openCookie(url.searchParams.get('t'));
        if (!opened.ok) return sendLanStatePage(res, 401, opened.code, options.webDist, head);
        res.writeHead(303, { 'Set-Cookie': sessionCookie(opened.cookie), Location: url.pathname, 'Content-Length': 0 });
        res.end();
        return;
      }
      const auth = sessions.checkCookie(readSessionCookie(req));
      if (!auth.ok) return sendLanStatePage(res, 401, auth.code, options.webDist, head);
      if (!isSessionProject(auth.session, workspace, project)) return sendJson(res, 403, { code: 'LAN_PROJECT_FORBIDDEN' }, head);
      // The shell contains no project data, which is fetched via /api/lan/prototype.
      const shell = await resolveInside(options.webDist, ['index.html']);
      if (!shell) return sendNotFound(res);
      return sendFile(req, res, shell);
    }

    const auth = sessions.checkCookie(readSessionCookie(req));
    if (!auth.ok) return sendTokenError(res, auth.code);
    const { session } = auth;

    if (url.pathname === '/api/lan/prototype') {
      const project = await loadProject(options.home, session.workspace, session.project);
      if (!project) return sendJson(res, 404, { code: 'PROJECT_NOT_FOUND' });
      const [frames, flows] = await Promise.all([readFrames(project.dir), readFlows(project.dir)]);
      const info = getInfo();
      const body: LanPrototypeResponse = {
        project: { workspace: project.workspace, slug: project.slug, name: project.name },
        startFrame: pickStartFrame(flows, frames),
        frames,
        flows,
        expiresAt: new Date(session.expiresAt).toISOString(),
        frameBase: `${info.frameOrigin}/__lan/${encodeURIComponent(project.workspace)}/${encodeURIComponent(project.slug)}/`,
      };
      return sendJson(res, 200, body, head);
    }

    if (parts[1] === 'api') return sendNotFound(res);
    const segments = safeSegments(parts.slice(1));
    const file = segments && (await resolveInside(options.webDist, segments));
    if (!file) return sendNotFound(res);
    await sendFile(req, res, file);
  };
}

/** LAN viewing for one Studio home: the session store and the LAN app and frame listeners (closed until enabled). */
export function createLan(home: string, options: LanOptions = {}, events?: LanEventSource): LanServer {
  const now = options.now ?? Date.now;
  const sessions = new LanSessionStore({ now, ttlMs: options.ttlMs });
  const webDist = options.webDist ?? DEFAULT_WEB_DIST;
  return new LanServer({
    sessions,
    home,
    createAppListener: (getInfo) => createLanAppListener({ home, webDist }, sessions, getInfo),
    events,
    host: options.host,
    port: options.port ?? DEFAULT_LAN_PORT,
    framePort: options.framePort ?? DEFAULT_LAN_FRAME_PORT,
    networkInterfaces: options.networkInterfaces,
    defaultInterface: options.defaultInterface,
    now,
    timer: options.timer,
    log: options.log,
  });
}
