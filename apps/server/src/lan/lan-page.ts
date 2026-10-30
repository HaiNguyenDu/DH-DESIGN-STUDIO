import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import path from 'node:path';
import type { LanErrorCode } from './lan-session.js';

/** Same texts as `vi.phone` in apps/web (the page is served before the web app may load; a test keeps them equal). */
export const LAN_PAGE_TEXT = {
  retry: 'Thử lại',
  expiredTitle: 'Link xem qua LAN đã hết hạn',
  expiredText: 'Studio tự tắt xem qua LAN sau 2 giờ, hoặc ai đó đã tắt.',
  expiredSteps: [
    'Trên Mac, mở hộp thoại Xem qua LAN rồi bật lại.',
    'Quét mã QR mới hoặc mở link mới, rồi bấm Thử lại.',
  ],
  invalidTitle: 'Link không hợp lệ',
  invalidText: 'Link thiếu hoặc sai token.',
  invalidSteps: [
    'Trên Mac, mở hộp thoại Xem qua LAN và chép lại link đầy đủ.',
    'Mở link mới trên điện thoại rồi bấm Thử lại.',
  ],
} as const;

// Studio theme like index.html of the web app, and "Thử lại" reloads the page.
const SCRIPT =
  "(function(){var s=null;try{s=localStorage.getItem('studio.theme')}catch(e){}" +
  "var d=s==='dark'||(s!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches);" +
  "document.documentElement.setAttribute('data-studio-theme',d?'dark':'light');" +
  "document.addEventListener('click',function(e){if(e.target.closest('[data-retry]'))location.reload()})})();";
const SCRIPT_HASH = `'sha256-${createHash('sha256').update(SCRIPT).digest('base64')}'`;

// Lucide ClockAlert and Link2Off, as PhonePrototype renders them.
const ICON_ATTRS =
  'xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="icon" aria-hidden="true"';
const EXPIRED_ICON = `<svg ${ICON_ATTRS}><path d="M12 6v6l4 2"/><path d="M20 12v5"/><path d="M20 21h.01"/><path d="M21.25 8.2A10 10 0 1 0 16 21.16"/></svg>`;
const INVALID_ICON = `<svg ${ICON_ATTRS}><path d="M9 17H7A5 5 0 0 1 7 7"/><path d="M15 7h2a5 5 0 0 1 4 8"/><line x1="8" x2="12" y1="12" y2="12"/><line x1="2" x2="22" y1="2" y2="22"/></svg>`;

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const cssCache = new Map<string, Promise<string>>();

/** Stylesheets of the web build, inlined: every LAN asset needs the session cookie this page is about. */
function webCss(webDist: string): Promise<string> {
  let css = cssCache.get(webDist);
  if (!css) {
    css = (async () => {
      try {
        const html = await readFile(path.join(webDist, 'index.html'), 'utf8');
        const hrefs = [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]*href="\/([^"]+\.css)"/g)].map((m) => m[1]!);
        const files = await Promise.all(hrefs.map((href) => readFile(path.join(webDist, ...href.split('/')), 'utf8')));
        return files.join('\n').replace(/<\/style/gi, '<\\/style');
      } catch {
        return '';
      }
    })();
    cssCache.set(webDist, css);
  }
  return css;
}

/** The phone "link không hợp lệ" / "đã hết hạn" screen (mockup phone-prototype#invalid-token, #expired) as a static page. */
export async function sendLanStatePage(
  res: ServerResponse,
  status: number,
  code: LanErrorCode,
  webDist: string,
  head = false,
): Promise<void> {
  const t = LAN_PAGE_TEXT;
  const expired = code === 'LAN_LINK_EXPIRED';
  const title = expired ? t.expiredTitle : t.invalidTitle;
  const steps = (expired ? t.expiredSteps : t.invalidSteps).map((step) => `<li>${escapeHtml(step)}</li>`).join('');
  const css = await webCss(webDist);
  const html = `<!doctype html>
<html lang="vi" data-studio-theme="light">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${escapeHtml(title)}</title>
<script>${SCRIPT}</script>
<style>${css}</style>
</head>
<body class="studio">
<main class="phone-page">
<div class="mstate" role="alert">
<div class="mstate__main">
<span class="mstate__icon">${expired ? EXPIRED_ICON : INVALID_ICON}</span>
<h1 class="mstate__title">${escapeHtml(title)}</h1>
<p class="mstate__text">${escapeHtml(expired ? t.expiredText : t.invalidText)}</p>
<ol class="steps">${steps}</ol>
<span class="codechip mono">${code}</span>
</div>
<div class="mstate__actions"><button class="btn btn--primary btn--touch" type="button" data-retry>${escapeHtml(t.retry)}</button></div>
</div>
<div class="safe" aria-hidden="true"><i></i></div>
</main>
</body>
</html>`;
  const csp = res.getHeader('Content-Security-Policy');
  if (typeof csp === 'string') res.setHeader('Content-Security-Policy', `${csp}; script-src ${SCRIPT_HASH}`);
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': Buffer.byteLength(html) });
  res.end(head ? undefined : html);
}
