import type { RequestListener } from 'node:http';
import { injectRuntime, RUNTIME_ROUTE, runtimeFile } from '@studio/frame-runtime';
import { readSessionCookie, sendJson, sendNotFound, sendTokenError } from './lan-access.js';
import { loadProject } from './lan-project.js';
import type { LanSessionStore } from './lan-session.js';
import { resolveInside, safeSegments, sendFile } from './lan-static.js';

/** Top-level project folders a prototype may load; comments, reviews, docs, exports and data stay private. */
const FRAME_DIRS = new Set(['screens', 'system', 'assets']);

export interface FrameListenerOptions {
  home: string;
  sessions: LanSessionStore;
}

/** GET /__lan/<ws>/<project>/<path...> with the LAN session cookie: serves only prototype files inside the project folder. */
export function createFrameListener({ home, sessions }: FrameListenerOptions): RequestListener {
  return async (req, res) => {
    const check = sessions.checkCookie(readSessionCookie(req));
    if (!check.ok) return sendTokenError(res, check.code);
    const pathname = (req.url ?? '').split(/[?#]/)[0] ?? '';
    // The same frame-runtime as the canvas: it reports [data-nav] taps and applies the app theme.
    if (pathname === RUNTIME_ROUTE) return sendFile(req, res, runtimeFile);
    const parts = pathname.split('/');
    if (parts[0] !== '' || parts[1] !== '__lan') return sendNotFound(res);

    const segments = safeSegments(parts.slice(2));
    const [workspace, project, ...rest] = segments ?? [];
    const { session } = check;
    if (!segments) return sendNotFound(res);
    if (workspace !== session.workspace || project !== session.project) {
      return sendJson(res, 403, { code: 'LAN_PROJECT_FORBIDDEN' });
    }
    const loaded = await loadProject(home, session.workspace, session.project);
    if (!loaded || rest.length === 0 || !FRAME_DIRS.has(rest[0]!)) return sendNotFound(res);

    const file = await resolveInside(loaded.dir, rest);
    if (!file) return sendNotFound(res);
    await sendFile(req, res, file, (html) => injectRuntime(html, undefined));
  };
}
