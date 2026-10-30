import { createReadStream } from 'node:fs';
import { Body, Controller, Get, Header, HttpCode, Inject, Param, Post, Query, StreamableFile, UsePipes } from '@nestjs/common';
import {
  CompareImageQuerySchema,
  CompareQuerySchema,
  ProjectParamsSchema,
  SnapshotReviewBodySchema,
  StartReviewBodySchema,
  SubmitReviewBodySchema,
  type CompareImageQuery,
  type CompareQuery,
  type CompareResponse,
  type SnapshotReviewBody,
  type StartReviewBody,
  type SubmitReviewBody,
} from '@studio/contract';
import type { StudioCore } from '@studio/core';
import { httpValidationPipe } from '../common/errors.js';
import { STUDIO_CORE } from '../common/tokens.js';

/** Vòng review (E13). UI chỉ đọc; ba lệnh POST dành cho `studio review start|submit|snapshot` khi server đang chạy. */
@UsePipes(httpValidationPipe)
@Controller('api/projects')
export class ReviewsController {
  constructor(@Inject(STUDIO_CORE) private readonly core: StudioCore) {}

  @Get(':ws/:p/reviews')
  list(@Param({ schema: ProjectParamsSchema }) params: { ws: string; p: string }) {
    return this.core.listReviews(params.ws, params.p);
  }

  @Post(':ws/:p/reviews/start')
  start(@Param({ schema: ProjectParamsSchema }) params: { ws: string; p: string }, @Body({ schema: StartReviewBodySchema }) body: StartReviewBody) {
    return this.core.startReview(params.ws, params.p, body);
  }

  @Post(':ws/:p/reviews/submit')
  @HttpCode(200)
  submit(@Param({ schema: ProjectParamsSchema }) params: { ws: string; p: string }, @Body({ schema: SubmitReviewBodySchema }) body: SubmitReviewBody) {
    return this.core.submitReview(params.ws, params.p, body);
  }

  @Post(':ws/:p/reviews/snapshot')
  @HttpCode(200)
  snapshot(@Param({ schema: ProjectParamsSchema }) params: { ws: string; p: string }, @Body({ schema: SnapshotReviewBodySchema }) body: SnapshotReviewBody) {
    return this.core.snapshotReview(params.ws, params.p, body);
  }

  /** Kiểu so sánh Khác biệt: số điểm ảnh khác giữa phiên bản `a` và `b`, kèm đường dẫn ảnh diff. */
  @Get(':ws/:p/compare')
  async compare(@Param({ schema: ProjectParamsSchema }) params: { ws: string; p: string }, @Query({ schema: CompareQuerySchema }) query: CompareQuery): Promise<CompareResponse> {
    const result = await this.core.compare(params.ws, params.p, query);
    const search = new URLSearchParams({ frame: query.frame, a: query.a, b: query.b, theme: result.theme, ...(query.scheme && { scheme: query.scheme }) });
    return { ...result, diffUrl: `/api/projects/${params.ws}/${params.p}/compare/diff?${search}` };
  }

  /** Ảnh diff PNG (nền trong suốt, vùng khác tô màu diff); đọc từ `.studio/compare/`, chưa có thì so ngay. */
  @Get(':ws/:p/compare/diff')
  @Header('Cache-Control', 'no-cache')
  async compareDiff(@Param({ schema: ProjectParamsSchema }) params: { ws: string; p: string }, @Query({ schema: CompareQuerySchema }) query: CompareQuery) {
    const file = await this.core.getCompareDiffFile(params.ws, params.p, query);
    return new StreamableFile(createReadStream(file), { type: 'image/png' });
  }

  /** Ảnh 2x của một phiên bản cho kiểu Cạnh nhau và Thanh trượt. */
  @Get(':ws/:p/compare/image')
  @Header('Cache-Control', 'no-cache')
  async compareImage(@Param({ schema: ProjectParamsSchema }) params: { ws: string; p: string }, @Query({ schema: CompareImageQuerySchema }) query: CompareImageQuery) {
    const file = await this.core.getCompareImageFile(params.ws, params.p, query);
    return new StreamableFile(createReadStream(file), { type: 'image/png' });
  }
}
