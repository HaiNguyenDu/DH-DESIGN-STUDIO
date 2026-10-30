import type { ServerResponse } from 'node:http';

export const LOCAL_HOST = '127.0.0.1';

/** Verbatim from docs/04-architecture.md section 4. */
export const FRAME_CSP =
  "default-src 'self'; img-src 'self' data:; font-src 'self'; style-src 'self' 'unsafe-inline'";

/**
 * ASSUMPTION: the docs define no CSP for the app, so this is a self-chosen strict policy.
 * frame-src is only the frame origin (local 4318, or the LAN frame origin when LAN is on);
 * connect-src adds same-host ws when the listener has WebSocket (the LAN listener does not).
 */
export function appCsp(frameOrigin: string, wsOrigin?: string): string {
  return [
    "default-src 'self'",
    "img-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    wsOrigin ? `connect-src 'self' ${wsOrigin}` : "connect-src 'self'",
    `frame-src ${frameOrigin}`,
    "object-src 'none'",
    "base-uri 'none'",
  ].join('; ');
}

export const APP_CSP = appCsp('http://127.0.0.1:4318', 'ws://127.0.0.1:4317');

export function applySecurityHeaders(res: ServerResponse, csp: string): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', csp);
}

export function maskToken(token: string): string {
  return token.length === 0 ? '' : `${token.slice(0, 4)}…`;
}

/** Masks the token in a URL (`token=` query and `/__lan/<token>/` segment) before logging. */
export function redactUrl(url: string): string {
  return url
    .replace(/([?&]token=)([^&#]*)/g, (_m, p: string, t: string) => `${p}${maskToken(t)}`)
    .replace(/(\/__lan\/)([^/?#]*)/g, (_m, p: string, t: string) => `${p}${maskToken(t)}`);
}
