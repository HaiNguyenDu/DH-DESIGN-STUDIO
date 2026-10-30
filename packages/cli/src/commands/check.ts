import { Option, type Command } from 'commander';
import type { CheckCounts, RenderErrorRecord, WaivedFinding } from '@studio/contract';
import { parseProjectRef, withJson, type ProjectRef } from '../args.js';
import { openBackend, type ProjectBackend } from '../backend/index.js';
import { CliError, EXIT_BLOCKED } from '../errors.js';
import type { CommandContext } from '../io.js';
import { resolveTargets } from './targets.js';

interface FrameError extends RenderErrorRecord {
  frame: string;
  theme: string;
}

export function registerCheck(program: Command, ctx: CommandContext): void {
  withJson(program.command('check').description('Chạy bộ kiểm (mặc định mọi frame, mọi theme)'))
    .argument('<ref>', '<workspace>/<project>', parseProjectRef)
    .option('--frame <id>', 'Chỉ kiểm một frame, ví dụ S07 hoặc S07@het-gio')
    .option('--theme <name>', 'Chỉ kiểm một theme')
    .addOption(new Option('--project-wide', 'Kiểm xuyên màn C-XF-01 đến C-XF-04 trên mọi frame, ở theme đầu').conflicts(['frame', 'theme']))
    .action(async (ref: ProjectRef, options: { frame?: string; theme?: string; projectWide?: boolean }) => {
      const backend = await openBackend(ctx, ref);
      try {
        if (options.projectWide) return await checkProjectWide(backend, ctx);
        const target = await resolveTargets(backend, options);
        const runs = await Promise.all(
          target.frames.flatMap((frame) => target.themes.map(async (theme) => ({ frame, theme, outcome: await backend.check(frame, theme) }))),
        );

        const findings: (WaivedFinding & { frame: string })[] = [];
        const errors: FrameError[] = [];
        const counts: CheckCounts = { block: 0, should: 0, hint: 0 };
        for (const { frame, theme, outcome } of runs) {
          if (outcome.status === 'error') {
            errors.push({ frame, theme, ...outcome.error });
            continue;
          }
          for (const finding of outcome.checks.findings) {
            findings.push({ frame, ...finding });
            if (!finding.waived) counts[finding.severity] += 1;
          }
        }
        // Frame không kiểm được chưa biết có lỗi Chặn hay không, nên cũng giữ lại như cổng chặn.
        ctx.print({ project: target.ref, findings, counts, ...(errors.length > 0 && { errors }) });
        if (counts.block > 0 || errors.length > 0) {
          const message = [counts.block > 0 && `Còn ${counts.block} lỗi Chặn chưa miễn trừ`, errors.length > 0 && `${errors.length} lần kiểm không chạy được`].filter(Boolean).join(', ');
          throw new CliError('CHECK_BLOCKED', message, EXIT_BLOCKED, { counts });
        }
      } finally {
        await backend.close();
      }
    });
}

/** In `{ project, findings, counts }` như `studio check`; mã 2 khi có C-XF-01 (mức Chặn) hoặc có frame không đo được. */
async function checkProjectWide(backend: ProjectBackend, ctx: CommandContext): Promise<void> {
  const { project, findings, counts, errors } = await backend.checkProjectWide();
  ctx.print({ project, findings, counts, ...(errors && { errors }) });
  if (counts.block > 0 || errors) {
    const message = [counts.block > 0 && `Còn ${counts.block} lỗi Chặn xuyên màn`, errors && `${errors.length} frame không đo được`].filter(Boolean).join(', ');
    throw new CliError('CHECK_BLOCKED', message, EXIT_BLOCKED, { counts });
  }
}
