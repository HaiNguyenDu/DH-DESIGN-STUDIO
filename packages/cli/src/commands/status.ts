import type { Command } from 'commander';
import { Argument } from 'commander';
import { ScreenStatusSchema, type ScreenStatus } from '@studio/contract';
import { parseProjectRef, withJson, type ProjectRef } from '../args.js';
import { openBackend } from '../backend/index.js';
import type { CommandContext } from '../io.js';

export function registerStatus(program: Command, ctx: CommandContext): void {
  withJson(program.command('status').description('Đổi trạng thái của màn (sang in-review bị chặn nếu còn lỗi Chặn chưa miễn trừ)'))
    .argument('<ref>', '<workspace>/<project>', parseProjectRef)
    .argument('<frame>', 'Mã frame của màn, ví dụ S07')
    .addArgument(new Argument('<status>', 'Trạng thái mới').choices(ScreenStatusSchema.options))
    .action(async (ref: ProjectRef, frame: string, status: ScreenStatus) => {
      const backend = await openBackend(ctx, ref);
      try {
        ctx.print(await backend.setStatus(frame, status));
      } finally {
        await backend.close();
      }
    });
}
