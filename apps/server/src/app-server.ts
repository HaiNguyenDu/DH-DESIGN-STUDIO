import http from 'node:http';
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { APP_CSP, applySecurityHeaders, LOCAL_HOST, redactUrl } from './common/security';
import type { NetworkInterfaces } from './lan/lan-address';
import { sendJson, sendNotFound, sendTokenError } from './lan/lan-access';
import { loadProject, pickStartFrame, readFlows, readFrames } from './lan/lan-project';
import { LanServer, LanServerError } from './lan/lan-server';
import type { LanInfo, LanStatus, LanTimer } from './lan/lan-server';
import { LanSessionStore } from './lan/lan-session';
import type { Clock } from './lan/lan-session';
import { resolveInside, safeSegments, sendFile } from './lan/lan-static';

export const DEFAULT_APP_PORT = 4317;
export const DEFAULT_FRAME_PORT = 4318;

const DEFAULT_WEB_DIST = fileURLToPath(new URL('../../web/dist', import.meta.url));
const MAX_BODY_BYTES = 4096;

export interface AppServerOptions {
  /** $STUDIO_HOME */
  home: string;
  /** Local listener, always 127.0.0.1. */
  localHost?: string;
  localPort?: number;
  /** LAN IP; when empty it is picked from the network interfaces. */
  lanHost?: string;
  lanPort?: number;
  lanFramePort?: number;
  webDist?: string;
  now?: Clock;
  timer?: LanTimer;
  networkInterfaces?: () => NetworkInterfaces;
  log?: (line: string) => void;
}

export interface AppServer {
  local: http.Server;
  lan: LanServer;
  start(): Promise<{ origin: string; port: number }>;
  close(): Promise<void>;
}

const lanBody = (status: LanStatus | null) =>
  status
    ? {
        enabled: true,
        workspace: status.session.workspace,
        project: status.session.project,
        url: status.url,
        expiresAt: new Date(status.session.expiresAt).toISOString(),
      }
    : { enabled: false };

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new Error('BODY_TOO_LARGE');
    chunks.push(chunk as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function createLanAppListener(
  options: { home: string; webDist: string },
  sessions: LanSessionStore,
  getInfo: () => LanInfo,
): RequestListener {
  return async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://lan.invalid');

    if (url.pathname === '/api/lan/prototype') {
      const check = sessions.check(url.searchParams.get('token'));
      if (!check.ok) return sendTokenError(res, check.code);
      const { session } = check;
      const project = await loadProject(options.home, session.workspace, session.project);
      if (!project) return sendJson(res, 404, { code: 'PROJECT_NOT_FOUND' });
      const [frames, flows] = await Promise.all([readFrames(project.dir), readFlows(project.dir)]);
      const info = getInfo();
      return sendJson(
        res,
        200,
        {
          project: { workspace: project.workspace, slug: project.slug, name: project.name },
          startFrame: pickStartFrame(flows, frames),
          frames,
          flows,
          expiresAt: new Date(session.expiresAt).toISOString(),
          frameBase: `${info.frameOrigin}/__lan/${session.token}/${encodeURIComponent(project.workspace)}/${encodeURIComponent(project.slug)}/`,
        },
        req.method === 'HEAD',
      );
    }

    const parts = url.pathname.split('/');
    if (parts[1] === 'api') return sendNotFound(res);

    // App shell for /p/<ws>/<project>: contains no project data, which is fetched via /api/lan/prototype.
    const isShell = parts[1] === 'p' && parts.length === 4 && parts[2] && parts[3];
    const segments = isShell ? ['index.html'] : safeSegments(parts.slice(1));
    const file = segments && (await resolveInside(options.webDist, segments));
    if (!file) return sendNotFound(res);
    await sendFile(req, res, file);
  };
}

export function createAppServer(options: AppServerOptions): AppServer {
  const localHost = options.localHost ?? LOCAL_HOST;
  const now = options.now ?? Date.now;
  const log = options.log ?? (() => {});
  const sessions = new LanSessionStore({ now });
  const webDist = options.webDist ?? DEFAULT_WEB_DIST;

  const lan = new LanServer({
    sessions,
    home: options.home,
    createAppListener: (getInfo) => createLanAppListener({ home: options.home, webDist }, sessions, getInfo),
    host: options.lanHost,
    port: options.lanPort ?? DEFAULT_APP_PORT,
    framePort: options.lanFramePort ?? DEFAULT_FRAME_PORT,
    networkInterfaces: options.networkInterfaces,
    now,
    timer: options.timer,
    log,
  });

  const allowedHosts = (port: number) =>
    new Set([`${localHost}:${port}`, `localhost:${port}`]);
  const allowedOrigins = (port: number) =>
    new Set([`http://${localHost}:${port}`, `http://localhost:${port}`]);

  /**
   * ASSUMPTION (temporary M4 host): the local listener serves the web build and the project name
   * so the LAN dialog works at /w/<ws>/<project>. Replaced by NestJS when merged with the program branch.
   */
  const handleLocalOther = async (req: IncomingMessage, res: ServerResponse, pathname: string) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendNotFound(res);
    const parts = pathname.split('/');
    if (parts[1] === 'api') {
      // GET /api/workspaces/<ws>/projects/<project>
      const [, , ws, wsName, projects, slug, ...rest] = parts;
      const names =
        ws === 'workspaces' && projects === 'projects' && !rest.length && safeSegments([wsName ?? '', slug ?? '']);
      const project = names && (await loadProject(options.home, names[0] ?? '', names[1] ?? ''));
      if (!project) return sendNotFound(res);
      const body = { workspace: project.workspace, slug: project.slug, name: project.name };
      return sendJson(res, 200, body, req.method === 'HEAD');
    }
    // App shell for / and /w/<ws>/<project>; everything else is a static asset of the web build.
    const isShell = parts.length === 2 ? !parts[1] : parts[1] === 'w' && parts.length === 4 && parts[2] && parts[3];
    const segments = isShell ? ['index.html'] : safeSegments(parts.slice(1));
    const file = segments && (await resolveInside(webDist, segments));
    if (!file) return sendNotFound(res);
    await sendFile(req, res, file);
  };

  const handleLocal = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const port = (local.address() as AddressInfo).port;
    const origin = req.headers.origin;
    // Blocks DNS rebinding and cross-origin calls to the control endpoints.
    if (!allowedHosts(port).has(req.headers.host ?? '') || (origin && !allowedOrigins(port).has(origin))) {
      return sendJson(res, 403, { code: 'FORBIDDEN' });
    }
    const pathname = new URL(req.url ?? '/', 'http://local.invalid').pathname;
    if (pathname !== '/api/lan') return handleLocalOther(req, res, pathname);

    if (req.method === 'GET') return sendJson(res, 200, lanBody(await lan.status()));
    if (req.method === 'DELETE') {
      await lan.disable();
      return sendJson(res, 200, { enabled: false });
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST, DELETE');
      return sendJson(res, 405, { code: 'METHOD_NOT_ALLOWED' });
    }

    let body: { workspace?: unknown; project?: unknown };
    try {
      body = (await readJsonBody(req)) as typeof body;
    } catch {
      return sendJson(res, 400, { code: 'BAD_REQUEST' });
    }
    const workspace = typeof body?.workspace === 'string' ? body.workspace : '';
    const slug = typeof body?.project === 'string' ? body.project : '';
    if (!(await loadProject(options.home, workspace, slug))) {
      return sendJson(res, 404, { code: 'PROJECT_NOT_FOUND' });
    }
    try {
      return sendJson(res, 200, lanBody(await lan.enable(workspace, slug)));
    } catch (error) {
      if (error instanceof LanServerError) {
        log(`[lan] ${error.message}`);
        return sendJson(res, 503, { code: error.code });
      }
      throw error;
    }
  };

  const local = http.createServer((req, res) => {
    applySecurityHeaders(res, APP_CSP);
    res.on('finish', () => log(`[local] ${req.method} ${redactUrl(req.url ?? '')} ${res.statusCode}`));
    handleLocal(req, res).catch(() => {
      if (res.headersSent) res.destroy();
      else sendJson(res, 500, { code: 'INTERNAL_ERROR' });
    });
  });

  return {
    local,
    lan,
    start: () =>
      new Promise((resolve, reject) => {
        local.once('error', reject);
        local.listen({ host: localHost, port: options.localPort ?? DEFAULT_APP_PORT }, () => {
          local.off('error', reject);
          const { port } = local.address() as AddressInfo;
          log(`[local] nghe tại http://${localHost}:${port}`);
          resolve({ origin: `http://${localHost}:${port}`, port });
        });
      }),
    close: async () => {
      await lan.disable();
      await new Promise<void>((resolve) => {
        local.close(() => resolve());
        local.closeAllConnections();
      });
    },
  };
}

