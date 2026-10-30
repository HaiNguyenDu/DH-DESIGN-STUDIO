import type { ServerResponse } from 'node:http';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { PortRef } from './tokens.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Chống DNS rebinding: Host phải đúng `127.0.0.1:<cổng>` hoặc `localhost:<cổng>`. */
export const isAllowedHost = (host: string | undefined, port: number): boolean =>
  host !== undefined && [`127.0.0.1:${port}`, `localhost:${port}`].includes(host.toLowerCase());

export const isAllowedOrigin = (origin: string, port: number): boolean => [`http://127.0.0.1:${port}`, `http://localhost:${port}`].includes(origin.toLowerCase());

/** Origin của WS upgrade: không có Origin (client không phải trình duyệt) thì cho qua, có thì phải cùng origin. */
export const isAllowedUpgrade = (host: string | undefined, origin: string | undefined, port: number): boolean =>
  isAllowedHost(host, port) && (origin === undefined || isAllowedOrigin(origin, port));

/**
 * Hook `onRequest` của Fastify: chặn Host lạ ở mọi request; với request ghi (không phải GET/HEAD/OPTIONS)
 * có Origin thì Origin phải cùng origin, để trang web khác không POST được vào server cục bộ.
 */
export function createRequestGuard(ref: PortRef) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const origin = request.headers.origin;
    if (!isAllowedHost(request.headers.host, ref.port)) {
      return reply.code(403).send({ statusCode: 403, code: 'HOST_NOT_ALLOWED', message: 'Host không được phép' });
    }
    if (origin !== undefined && !SAFE_METHODS.has(request.method) && !isAllowedOrigin(origin, ref.port)) {
      return reply.code(403).send({ statusCode: 403, code: 'ORIGIN_NOT_ALLOWED', message: 'Origin không được phép' });
    }
  };
}

/** Verbatim from docs/04-architecture.md section 4: same origin only, which also enforces "no network resources". */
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
