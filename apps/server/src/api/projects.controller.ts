import { Body, Controller, Get, Headers, Inject, Param, Patch, Post, Query, UsePipes } from '@nestjs/common';
import {
  AddMessageBodySchema,
  CommentParamsSchema,
  CreateCommentBodySchema,
  FrameParamsSchema,
  PatchCommentBodySchema,
  PatchProjectBodySchema,
  ProjectParamsSchema,
  ThemeQuerySchema,
  type AddMessageBody,
  type CreateCommentBody,
  type PatchCommentBody,
  type PatchProjectBody,
} from '@studio/contract';
import { humanActor, type Actor, type StudioCore } from '@studio/core';
import { httpValidationPipe } from '../common/errors.js';
import { STUDIO_CORE } from '../common/tokens.js';

/** Người gọi API là human, trừ khi client tự khai `X-Studio-Actor: agent[:<tên>]` (agent đi qua API, để luật AC27 áp dụng như ở CLI). */
const actorOf = (header: string | undefined): Actor => {
  const match = /^agent(?::(.+))?$/.exec(header?.trim() ?? '');
  return match ? { kind: 'agent', name: match[1]?.trim() || 'agent' } : humanActor();
};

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

  @Get(':ws/:p/comments')
  comments(
    @Param({ schema: ProjectParamsSchema }) params: { ws: string; p: string },
    @Query({ schema: ThemeQuerySchema }) query: { theme?: 'light' | 'dark' },
  ) {
    return this.core.listComments(params.ws, params.p, query.theme);
  }

  @Post(':ws/:p/comments')
  createComment(
    @Param({ schema: ProjectParamsSchema }) params: { ws: string; p: string },
    @Body({ schema: CreateCommentBodySchema }) body: CreateCommentBody,
    @Headers('x-studio-actor') actor?: string,
  ) {
    return this.core.createComment(params.ws, params.p, body, actorOf(actor));
  }

  @Post(':ws/:p/comments/:id/messages')
  addMessage(
    @Param({ schema: CommentParamsSchema }) params: { ws: string; p: string; id: string },
    @Body({ schema: AddMessageBodySchema }) body: AddMessageBody,
    @Headers('x-studio-actor') actor?: string,
  ) {
    return this.core.addCommentMessage(params.ws, params.p, params.id, body.body, actorOf(actor));
  }

  @Patch(':ws/:p/comments/:id')
  patchComment(
    @Param({ schema: CommentParamsSchema }) params: { ws: string; p: string; id: string },
    @Body({ schema: PatchCommentBodySchema }) body: PatchCommentBody,
    @Headers('x-studio-actor') actor?: string,
  ) {
    return this.core.setCommentStatus(params.ws, params.p, params.id, body, actorOf(actor));
  }
}
