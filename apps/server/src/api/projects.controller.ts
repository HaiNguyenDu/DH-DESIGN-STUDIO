import { Body, Controller, Get, Inject, Param, Patch, Query, UsePipes } from '@nestjs/common';
import {
  FrameParamsSchema,
  PatchProjectBodySchema,
  ProjectParamsSchema,
  ThemeQuerySchema,
  type PatchProjectBody,
} from '@studio/contract';
import type { StudioCore } from '@studio/core';
import { httpValidationPipe } from '../common/errors.js';
import { STUDIO_CORE } from '../common/tokens.js';

@UsePipes(httpValidationPipe)
@Controller('api/projects')
export class ProjectsController {
  constructor(@Inject(STUDIO_CORE) private readonly core: StudioCore) {}

  @Patch(':ws/:p')
  patch(@Param({ schema: ProjectParamsSchema }) params: { ws: string; p: string }, @Body({ schema: PatchProjectBodySchema }) body: PatchProjectBody) {
    return this.core.patchProject(params.ws, params.p, body);
  }

  @Get(':ws/:p/canvas')
  canvas(
    @Param({ schema: ProjectParamsSchema }) params: { ws: string; p: string },
    @Query({ schema: ThemeQuerySchema }) query: { theme?: 'light' | 'dark' },
  ) {
    return this.core.getCanvas(params.ws, params.p, query.theme);
  }

  @Get(':ws/:p/frames/:id/checks')
  checks(
    @Param({ schema: FrameParamsSchema }) params: { ws: string; p: string; id: string },
    @Query({ schema: ThemeQuerySchema }) query: { theme?: 'light' | 'dark' },
  ) {
    return this.core.getFrameChecks(params.ws, params.p, params.id, query.theme);
  }
}
