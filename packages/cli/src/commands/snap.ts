import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Command } from 'commander';
import { projectDir } from '@studio/core';
import { parseProjectRef, withJson, type ProjectRef } from '../args.js';
import { openBackend } from '../backend/index.js';
import { CliError, EXIT_INVALID, EXIT_NOT_FOUND } from '../errors.js';
import type { CommandContext } from '../io.js';
import { pngSize } from '../png.js';
import { resolveTargets } from './targets.js';

interface SnapImage {
  theme: string;
  scale: 1 | 2;
  width: number;
  height: number;
  path: string;
}

export function registerSnap(program: Command, ctx: CommandContext): void {
  withJson(program.command('snap').description('Chụp frame thành PNG 1x và 2x cho từng theme'))
    .argument('<ref>', '<workspace>/<project>', parseProjectRef)
    .requiredOption('--frame <id>', 'Frame cần chụp, ví dụ S07 hoặc S07@het-gio')
    .option('--theme <name>', 'Chỉ chụp một theme (mặc định mọi theme)')
    .option('--out <dir>', 'Thư mục ghi ảnh (mặc định <project>/.studio/snap/<frame>)')
    .action(async (ref: ProjectRef, options: { frame: string; theme?: string; out?: string }) => {
      const backend = await openBackend(ctx, ref);
      try {
        const target = await resolveTargets(backend, options);
        const results = await Promise.all(target.themes.map(async (theme) => ({ theme, outcome: await backend.snap(options.frame, theme) })));

        const out = options.out ? resolve(options.out) : join(projectDir(ctx.home, ref.workspace, ref.slug), '.studio', 'snap', options.frame);
        await mkdir(out, { recursive: true });
        const images: SnapImage[] = [];
        let version = '';
        for (const { theme, outcome } of results) {
          if (outcome.status === 'error') {
            throw new CliError(outcome.error.code, outcome.error.message, outcome.error.code === 'FILE_MISSING' ? EXIT_NOT_FOUND : EXIT_INVALID, { theme, file: outcome.error.file });
          }
          version = outcome.version;
          for (const [scale, png] of [[1, outcome.png1x], [2, outcome.png2x]] as const) {
            const path = join(out, `${options.frame}.${theme}.${scale}x.png`);
            await writeFile(path, png);
            images.push({ theme, scale, ...pngSize(png), path });
          }
        }
        ctx.print({ frame: options.frame, version, images });
      } finally {
        await backend.close();
      }
    });
}
