import { Body, Controller, Get, Headers, HttpCode, Inject, Param, Patch, Post, Query, UsePipes } from '@nestjs/common';
import {
  AddMessageBodySchema,
  AddWaiverBodySchema,
  CommentParamsSchema,
  CreateCommentBodySchema,
  FrameParamsSchema,
  FrameStatusBodySchema,
  PatchCommentBodySchema,
  PatchProjectBodySchema,
  ProjectParamsSchema,
  ThemeQuerySchema,
  type AddMessageBody,
  type AddWaiverBody,
  type CreateCommentBody,
  type FrameStatusBody,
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

  /** Kết quả kiểm của cả project: mọi frame, mọi theme, kèm trạng thái và số đếm chưa miễn trừ. */
  @Get(':ws/:p/checks')
  projectChecks(@Param({ schema: ProjectParamsSchema }) params: { ws: string; p: string }) {
    return this.core.getProjectChecks(params.ws, params.p);
  }

  /** Kiểm xuyên màn C-XF-01 đến C-XF-04 ở theme đầu (docs/05 mục 1.8). Frame chưa có số đo thì vẽ bằng renderer của server rồi trả. */
  @Get(':ws/:p/checks/project-wide')
  projectWideChecks(@Param({ schema: ProjectParamsSchema }) params: { ws: string; p: string }) {
    return this.core.runProjectWideChecks(params.ws, params.p);
  }

  /** Cho CLI: chạy kiểm bằng renderer của server. Không có `?theme=` thì chạy mọi theme của project, mỗi theme một kết quả. */
  @Post(':ws/:p/frames/:id/checks/run')
  @HttpCode(200)
  runChecks(
    @Param({ schema: FrameParamsSchema }) params: { ws: string; p: string; id: string },
    @Query({ schema: ThemeQuerySchema }) query: { theme?: 'light' | 'dark' },
  ) {
    return this.core.runFrameChecks(params.ws, params.p, params.id, query.theme);
  }

  /** Cho CLI: chụp PNG 1x và 2x bằng renderer của server. Không có `?theme=` thì theme đầu của project. */
  @Post(':ws/:p/frames/:id/snap')
  @HttpCode(200)
  snap(
    @Param({ schema: FrameParamsSchema }) params: { ws: string; p: string; id: string },
    @Query({ schema: ThemeQuerySchema }) query: { theme?: 'light' | 'dark' },
  ) {
    return this.core.snapFrame(params.ws, params.p, params.id, query.theme);
  }

  @Post(':ws/:p/frames/:id/status')
  @HttpCode(200)
  async setStatus(
    @Param({ schema: FrameParamsSchema }) params: { ws: string; p: string; id: string },
    @Body({ schema: FrameStatusBodySchema }) body: FrameStatusBody,
    @Headers('x-studio-actor') actor?: string,
  ) {
    const screen = await this.core.setScreenStatus(params.ws, params.p, params.id, body.status, actorOf(actor));
    return { frame: params.id, status: screen.status, updatedAt: screen.updatedAt };
  }

  @Post(':ws/:p/frames/:id/waivers')
  addWaiver(
    @Param({ schema: FrameParamsSchema }) params: { ws: string; p: string; id: string },
    @Body({ schema: AddWaiverBodySchema }) body: AddWaiverBody,
    @Headers('x-studio-actor') actor?: string,
  ) {
    return this.core.addWaiver(params.ws, params.p, params.id, body, actorOf(actor));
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
