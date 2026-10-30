import type { RequestListener } from 'node:http';
import { fileURLToPath } from 'node:url';
import { sendJson, sendNotFound, sendTokenError } from './lan-access.js';
import type { NetworkInterfaces } from './lan-address.js';
import { loadProject, pickStartFrame, readFlows, readFrames } from './lan-project.js';
import { LanServer } from './lan-server.js';
import type { LanInfo, LanStatus, LanTimer } from './lan-server.js';
import { LanSessionStore } from './lan-session.js';
import type { Clock } from './lan-session.js';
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
  networkInterfaces?: () => NetworkInterfaces;
  log?: (line: string) => void;
}

/** Body of GET/POST /api/lan on the local listener. */
export const lanBody = (status: LanStatus | null) =>
  status
    ? {
        enabled: true,
        workspace: status.session.workspace,
        project: status.session.project,
        url: status.url,
        expiresAt: new Date(status.session.expiresAt).toISOString(),
      }
    : { enabled: false };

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

/** LAN viewing for one Studio home: the session store and the LAN app and frame listeners (closed until enabled). */
export function createLan(home: string, options: LanOptions = {}): LanServer {
  const now = options.now ?? Date.now;
  const sessions = new LanSessionStore({ now });
  const webDist = options.webDist ?? DEFAULT_WEB_DIST;
  return new LanServer({
    sessions,
    home,
    createAppListener: (getInfo) => createLanAppListener({ home, webDist }, sessions, getInfo),
    host: options.host,
    port: options.port ?? DEFAULT_LAN_PORT,
    framePort: options.framePort ?? DEFAULT_LAN_FRAME_PORT,
    networkInterfaces: options.networkInterfaces,
    now,
    timer: options.timer,
    log: options.log,
  });
}
