import { dirname } from 'node:path';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import fastifyStatic from '@fastify/static';
import type { StudioCore } from '@studio/core';
import { injectRuntime, runtimeFile } from '@studio/frame-runtime';
import { createRequestGuard } from '../common/security.js';
import type { PortRef } from '../common/tokens.js';
import { parseFrameUrl } from './frame-path.js';

/** CSP của frame (docs/04 mục 4): chỉ cùng origin, đồng thời ép luật "không tài nguyên từ mạng". */
export const FRAME_CSP = "default-src 'self'; img-src 'self' data:; font-src 'self'; style-src 'self' 'unsafe-inline'";

const readAll = async (payload: unknown): Promise<string> => {
  if (typeof payload === 'string') return payload;
  if (Buffer.isBuffer(payload)) return payload.toString('utf8');
  const chunks: Buffer[] = [];
  for await (const chunk of payload as AsyncIterable<Buffer | string>) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
};

export async function configureFrameApp(app: NestFastifyApplication, core: StudioCore, port: PortRef): Promise<void> {
  const fastify = app.getHttpAdapter().getInstance();
  fastify.addHook('onRequest', createRequestGuard(port));
  // `serve: false`: không tự đăng ký route, chỉ có `reply.sendFile` (root từng project truyền theo lần gọi).
  await app.register(fastifyStatic, { root: dirname(runtimeFile), serve: false, dotfiles: 'deny', index: false });

  fastify.addHook('onSend', async (request, reply, payload) => {
    reply.header('Content-Security-Policy', FRAME_CSP);
    const type = reply.getHeader('content-type');
    if (reply.statusCode !== 200 || payload == null || typeof type !== 'string' || !type.startsWith('text/html')) return payload;

    const target = parseFrameUrl(request.url);
    const frameId = target.kind === 'file' ? core.frameIdForFile(target.workspace, target.project, target.rel) : undefined;
    for (const header of ['content-length', 'etag', 'last-modified', 'accept-ranges']) reply.removeHeader(header);
    reply.header('Cache-Control', 'no-cache');
    return injectRuntime(await readAll(payload), frameId);
  });
}
