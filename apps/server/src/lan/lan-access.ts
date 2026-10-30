import http from 'node:http';
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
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

export interface LanHttpServerOptions {
  csp: () => string;
  handle: RequestListener;
  /** Whether the path has a route on this listener; unrouted paths return 404 for every method. */
  isRoute?: (pathname: string) => boolean;
  onResponse?: (req: IncomingMessage, res: ServerResponse) => void;
}

/**
 * Read-only LAN listener: adds security headers to every response, allows only GET/HEAD
 * on existing routes (otherwise 405), returns 404 for unrouted paths and rejects WebSocket upgrades with 404.
 */
export function createLanHttpServer(options: LanHttpServerOptions): http.Server {
  const server = http.createServer((req, res) => {
    applySecurityHeaders(res, options.csp());
    options.onResponse?.(req, res);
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
  server.on('upgrade', (_req, socket) => {
    const headers = [
      'HTTP/1.1 404 Not Found',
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
