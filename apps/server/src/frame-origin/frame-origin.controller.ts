import { dirname } from 'node:path';
import { Controller, Get, Inject, Req, Res } from '@nestjs/common';
import type { StudioCore } from '@studio/core';
import { runtimeFile } from '@studio/frame-runtime';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { STUDIO_CORE } from '../common/tokens.js';
import { parseFrameUrl } from './frame-path.js';

/** Handler GET duy nhất của frame origin: runtime hoặc một file trong project, qua `reply.sendFile` của @fastify/static. */
@Controller()
export class FrameOriginController {
  constructor(@Inject(STUDIO_CORE) private readonly core: StudioCore) {}

  @Get('*')
  async serve(@Req() request: FastifyRequest, @Res() reply: FastifyReply) {
    const target = parseFrameUrl(request.url);
    if (target.kind === 'forbidden') return reply.code(403).send({ statusCode: 403, code: 'FORBIDDEN', message: 'Đường dẫn không được phép' });
    if (target.kind === 'notFound') return reply.code(404).send({ statusCode: 404, code: 'NOT_FOUND', message: 'Không tìm thấy' });
    if (target.kind === 'runtime') return reply.header('Cache-Control', 'no-cache').sendFile('runtime.js', dirname(runtimeFile));
    return reply.sendFile(target.rel, this.core.projectDir(target.workspace, target.project));
  }
}
