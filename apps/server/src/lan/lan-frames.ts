import type { RequestListener } from 'node:http';
import { sendNotFound, sendTokenError } from './lan-access';
import { loadProject } from './lan-project';
import type { LanSessionStore } from './lan-session';
import { resolveInside, safeSegments, sendFile } from './lan-static';

export const NAV_VERSION = 1;

/** Frame navigation script: catches click/Enter on [data-nav] and receives the theme from the app. */
export const NAV_SCRIPT_SOURCE = `(function(){
var V=${NAV_VERSION};
var origin=(location.ancestorOrigins&&location.ancestorOrigins[0])||'*';
function go(e){
var el=e.target&&e.target.closest?e.target.closest('[data-nav]'):null;
if(!el)return;
var target=el.getAttribute('data-nav');
if(!target)return;
e.preventDefault();
parent.postMessage({version:V,type:'nav',target:target},origin);
}
document.addEventListener('click',go);
document.addEventListener('keydown',function(e){if(e.key==='Enter')go(e);});
window.addEventListener('message',function(e){
var d=e.data;
if(e.source!==parent||!d||d.version!==V||d.type!=='theme')return;
if(d.value==='light'||d.value==='dark')document.documentElement.setAttribute('data-theme',d.value);
});
})();`;

/** FRAME_CSP forbids inline scripts, so the script is served same-origin from a fixed path. */
export const NAV_SCRIPT_PATH = '/__lan-nav.js';
export const NAV_SCRIPT = `<script src="${NAV_SCRIPT_PATH}"></script>`;

export function injectNavScript(html: string): string {
  const at = html.toLowerCase().lastIndexOf('</body>');
  return at === -1 ? html + NAV_SCRIPT : html.slice(0, at) + NAV_SCRIPT + html.slice(at);
}

/** Top-level project folders a prototype may load; comments, reviews, docs, exports and data stay private. */
const FRAME_DIRS = new Set(['screens', 'system', 'assets']);

export interface FrameListenerOptions {
  home: string;
  sessions: LanSessionStore;
}

/** GET /__lan/<token>/<ws>/<project>/<path...>: serves only prototype files inside the project folder. */
export function createFrameListener({ home, sessions }: FrameListenerOptions): RequestListener {
  return async (req, res) => {
    const pathname = (req.url ?? '').split(/[?#]/)[0] ?? '';
    if (pathname === NAV_SCRIPT_PATH) {
      res.writeHead(200, {
        'Content-Type': 'text/javascript; charset=utf-8',
        'Content-Length': Buffer.byteLength(NAV_SCRIPT_SOURCE),
      });
      res.end(req.method === 'HEAD' ? undefined : NAV_SCRIPT_SOURCE);
      return;
    }
    const parts = pathname.split('/');
    if (parts[0] !== '' || parts[1] !== '__lan') return sendNotFound(res);

    let token: string;
    try {
      token = decodeURIComponent(parts[2] ?? '');
    } catch {
      token = '';
    }
    const check = sessions.check(token);
    if (!check.ok) return sendTokenError(res, check.code);

    const segments = safeSegments(parts.slice(3));
    const [workspace, project, ...rest] = segments ?? [];
    const { session } = check;
    if (!segments || workspace !== session.workspace || project !== session.project) {
      return sendNotFound(res);
    }
    const loaded = await loadProject(home, session.workspace, session.project);
    if (!loaded || rest.length === 0 || !FRAME_DIRS.has(rest[0]!)) return sendNotFound(res);

    const file = await resolveInside(loaded.dir, rest);
    if (!file) return sendNotFound(res);
    await sendFile(req, res, file, injectNavScript);
  };
}
