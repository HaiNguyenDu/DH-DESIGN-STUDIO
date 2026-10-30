import { createReadStream } from 'node:fs';
import { Controller, Get, Header, Inject, Param, Query, StreamableFile, UsePipes } from '@nestjs/common';
import { SnapshotParamsSchema, ThemeQuerySchema } from '@studio/contract';
import type { StudioCore } from '@studio/core';
import { httpValidationPipe } from '../common/errors.js';
import { STUDIO_CORE } from '../common/tokens.js';

@UsePipes(httpValidationPipe)
@Controller('snapshots')
export class SnapshotsController {
  constructor(@Inject(STUDIO_CORE) private readonly core: StudioCore) {}

  /** Ảnh chụp theo (phiên bản, theme). Thêm `?theme=`; bỏ thì lấy theme đầu của project. */
  @Get(':ws/:p/:frame/:version/:level')
  @Header('Cache-Control', 'no-cache')
  async snapshot(
    @Param({ schema: SnapshotParamsSchema }) params: { ws: string; p: string; frame: string; version: string; level: string },
    @Query({ schema: ThemeQuerySchema }) query: { theme?: 'light' | 'dark' },
  ) {
    const file = await this.core.getSnapshotFile(params.ws, params.p, params.frame, params.version, params.level, query.theme);
    return new StreamableFile(createReadStream(file), { type: params.level === '2x' ? 'image/png' : 'image/webp' });
  }
}
