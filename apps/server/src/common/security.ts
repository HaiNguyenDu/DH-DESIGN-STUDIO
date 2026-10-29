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
