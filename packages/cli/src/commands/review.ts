import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { InvalidArgumentError, type Command } from 'commander';
import { SnapshotReviewBodySchema, StartReviewBodySchema, SubmitReviewBodySchema } from '@studio/contract';
import { StudioError } from '@studio/core';
import { parseProjectRef, withJson, type ProjectRef } from '../args.js';
import { openBackend, type ProjectBackend } from '../backend/index.js';
import { CliError, EXIT_INVALID, EXIT_NOT_FOUND } from '../errors.js';
import type { CommandContext } from '../io.js';

const parseRound = (value: string): number => {
  if (!/^\d+$/.test(value) || Number(value) < 1) throw new InvalidArgumentError('Số vòng là số nguyên dương');
  return Number(value);
};

const parseFrames = (value: string): string[] => value.split(',').map((item) => item.trim());

/** Nội dung JSON của file reviewer. Không có file là 3; không phải JSON là `REVIEW_INVALID` (4). */
async function readReviewFile(file: string): Promise<unknown> {
  const path = resolve(file);
  const text = await readFile(path, 'utf8').catch((error: NodeJS.ErrnoException) => {
    throw new CliError('FILE_NOT_FOUND', `Không đọc được file ${path}: ${error.code ?? error.message}`, EXIT_NOT_FOUND);
  });
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new StudioError('REVIEW_INVALID', 'File review không phải JSON', { issues: [{ path: '', message: (error as Error).message }] });
  }
}

export function registerReview(program: Command, ctx: CommandContext): void {
  const review = program.command('review').description('Vòng review: mở vòng, nộp kết quả reviewer, chốt ảnh');

  const withBackend = async <T>(ref: ProjectRef, work: (backend: ProjectBackend) => Promise<T>): Promise<T> => {
    const backend = await openBackend(ctx, ref);
    try {
      return await work(backend);
    } finally {
      await backend.close();
    }
  };

  withJson(review.command('start').description('Mở vòng review mới cho các frame có màn đang in-review; đóng vòng đang mở'))
    .argument('<ref>', '<workspace>/<project>', parseProjectRef)
    .requiredOption('--frames <ids>', 'Frame của vòng, cách nhau bằng dấu phẩy, ví dụ S03,S07@het-gio', parseFrames)
    .action(async (ref: ProjectRef, options: { frames: string[] }) => {
      const body = StartReviewBodySchema.parse({ frames: options.frames });
      ctx.print(await withBackend(ref, (backend) => backend.startReview(body)));
    });

  withJson(review.command('submit').description('Ghi kết quả reviewer của một frame (kiểm schema, verdict tính lại)'))
    .argument('<ref>', '<workspace>/<project>', parseProjectRef)
    .requiredOption('--frame <id>', 'Frame được review, ví dụ S07 hoặc S07@het-gio')
    .requiredOption('--file <path>', 'File JSON theo schema review-frame')
    .option('--round <n>', 'Số vòng (mặc định vòng đang mở mới nhất)', parseRound)
    .action(async (ref: ProjectRef, options: { frame: string; file: string; round?: number }) => {
      const content = await readReviewFile(options.file);
      const body = SubmitReviewBodySchema.parse({ frame: options.frame, ...(options.round !== undefined && { round: options.round }), review: content });
      ctx.print(await withBackend(ref, (backend) => backend.submitReview(body)));
    });

  withJson(review.command('snapshot').description('Chép ảnh 2x mọi theme của các frame trong vòng vào reviews/round-NN/snapshots'))
    .argument('<ref>', '<workspace>/<project>', parseProjectRef)
    .option('--round <n>', 'Số vòng (mặc định vòng đang mở mới nhất)', parseRound)
    .action(async (ref: ProjectRef, options: { round?: number }) => {
      const body = SnapshotReviewBodySchema.parse(options.round !== undefined ? { round: options.round } : {});
      const result = await withBackend(ref, (backend) => backend.snapshotReview(body));
      if (result.errors.length > 0) {
        throw new CliError('SNAPSHOT_INCOMPLETE', `Không chụp được ${result.errors.length} ảnh của vòng ${result.round}`, EXIT_INVALID, { round: result.round, images: result.images, errors: result.errors });
      }
      ctx.print(result);
    });
}
