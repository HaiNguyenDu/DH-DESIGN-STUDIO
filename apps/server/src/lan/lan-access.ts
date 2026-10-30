import http from 'node:http';
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { applySecurityHeaders } from '../common/security.js';
import type { LanErrorCode } from './lan-session.js';

export function sendJson(res: ServerResponse, status: number, body: unknown, head = false): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(head ? undefined : payload);
}

export const sendNotFound = (res: ServerResponse): void => sendJson(res, 404, { code: 'NOT_FOUND' });

export const sendTokenError = (res: ServerResponse, code: LanErrorCode): void =>
  sendJson(res, 401, { code });

/** Cookie of a LAN viewing session. Cookies ignore the port, so the same cookie reaches the LAN frame listener. */
export const LAN_COOKIE = 'studio_lan';

export const sessionCookie = (id: string): string => `${LAN_COOKIE}=${id}; HttpOnly; SameSite=Lax; Path=/`;

export function readSessionCookie(req: IncomingMessage): string | null {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [name, ...value] = part.trim().split('=');
    if (name === LAN_COOKIE) return value.join('=');
  }
  return null;
}

export interface LanHttpServerOptions {
  /** Expected `Host` header (`<LAN IP>:<port>`), against DNS rebinding; other hosts get 403. */
  host: () => string | null;
  csp: () => string;
  handle: RequestListener;
  /** Whether the path has a route on this listener; unrouted paths return 404 for every method. */
  isRoute?: (pathname: string) => boolean;
  onResponse?: (req: IncomingMessage, res: ServerResponse) => void;
  /** Handles a WebSocket upgrade with an allowed Host; returns the HTTP status to reject with, or null once accepted. */
  onUpgrade?: (req: IncomingMessage, socket: Duplex, head: Buffer) => number | null;
}

const STATUS_TEXT: Record<number, string> = { 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found' };

/**
 * Read-only LAN listener: adds security headers to every response, allows only GET/HEAD
 * on existing routes (otherwise 405), returns 404 for unrouted paths. WebSocket upgrades go to `onUpgrade`; without it they get 404.
 */
export function createLanHttpServer(options: LanHttpServerOptions): http.Server {
  const server = http.createServer((req, res) => {
    applySecurityHeaders(res, options.csp());
    options.onResponse?.(req, res);
    const expectedHost = options.host();
    if (!expectedHost || req.headers.host?.toLowerCase() !== expectedHost) {
      sendJson(res, 403, { code: 'HOST_NOT_ALLOWED' });
      return;
    }
    const pathname = (req.url ?? '').split(/[?#]/)[0] ?? '';
    if (options.isRoute && !options.isRoute(pathname)) {
      sendNotFound(res);
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      sendJson(res, 405, { code: 'METHOD_NOT_ALLOWED' });
      return;
    }
    Promise.resolve(options.handle(req, res)).catch(() => {
      if (res.headersSent) res.destroy();
      else sendJson(res, 500, { code: 'INTERNAL_ERROR' });
    });
  });
  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const expectedHost = options.host();
    let status: number | null = 403;
    if (expectedHost && req.headers.host?.toLowerCase() === expectedHost) {
      status = options.onUpgrade ? options.onUpgrade(req, socket, head) : 404;
    }
    if (status === null) return;
    const headers = [
      `HTTP/1.1 ${status} ${STATUS_TEXT[status] ?? 'Error'}`,
      'Cache-Control: no-store',
      'Referrer-Policy: no-referrer',
      'X-Content-Type-Options: nosniff',
      `Content-Security-Policy: ${options.csp()}`,
      'Connection: close',
      'Content-Length: 0',
    ];
    socket.end(`${headers.join('\r\n')}\r\n\r\n`);
  });
  return server;
}
