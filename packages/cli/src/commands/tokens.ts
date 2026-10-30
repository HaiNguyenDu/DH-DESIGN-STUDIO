import { join } from 'node:path';
import type { Command } from 'commander';
import { writeProjectTokens } from '@studio/core';
import { parseProjectRef, refText, withJson, type ProjectRef } from '../args.js';
import { requireProjectDir } from '../backend/local-project.js';
import type { CommandContext } from '../io.js';

export function registerTokens(program: Command, { home, print }: CommandContext): void {
  const tokens = program.command('tokens').description('Token thiết kế');
  withJson(tokens.command('build').description('Build tokens/ (DTCG) thành system/tokens.css và system/tokens.contrast.json'))
    .argument('<ref>', '<workspace>/<project>', parseProjectRef)
    .action(async (ref: ProjectRef) => {
      const dir = await requireProjectDir(home, ref);
      // Token sai thì `writeProjectTokens` ném trước khi ghi file nào, nên hai file cũ giữ nguyên.
      const result = await writeProjectTokens(dir);
      print({
        project: refText(ref),
        themes: Object.keys(result.contrast.themes),
        files: { css: join(dir, 'system', 'tokens.css'), contrast: join(dir, 'system', 'tokens.contrast.json') },
      });
    });
}
