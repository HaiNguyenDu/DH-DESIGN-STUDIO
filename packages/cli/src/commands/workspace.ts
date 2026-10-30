import type { Command } from 'commander';
import { createWorkspace, workspaceDir } from '@studio/core';
import { withJson } from '../args.js';
import type { CommandContext } from '../io.js';

export function registerWorkspace(program: Command, { home, print }: CommandContext): void {
  const workspace = program.command('workspace').description('Quản lý workspace');
  withJson(workspace.command('create').description('Tạo workspace'))
    .argument('<slug>', 'Slug của workspace')
    .requiredOption('--name <name>', 'Tên hiển thị')
    .action(async (slug: string, options: { name: string }) => {
      const created = await createWorkspace({ home, name: options.name, slug });
      print({ workspace: created, path: workspaceDir(home, created.slug) });
    });
}
