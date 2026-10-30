import type { Command } from 'commander';
import { DeviceId, Platform, type Project } from '@studio/contract';
import { createProject, projectDir } from '@studio/core';
import { list, parseProjectRef, withJson, type ProjectRef } from '../args.js';
import type { CommandContext } from '../io.js';

export function registerProject(program: Command, { home, print }: CommandContext): void {
  const project = program.command('project').description('Quản lý project');
  withJson(project.command('create').description('Tạo project theo khuôn mẫu'))
    .argument('<ref>', '<workspace>/<slug>', parseProjectRef)
    .requiredOption('--name <name>', 'Tên hiển thị')
    .option('--platform <list>', 'Nền tảng, cách nhau bởi dấu phẩy', list(Platform.options, 'Nền tảng'))
    .option('--device <list>', 'Thiết bị, cách nhau bởi dấu phẩy; cái đầu là mặc định', list(DeviceId.options, 'Thiết bị'))
    .option('--lang <code>', 'Ngôn ngữ nội dung')
    .action(async (ref: ProjectRef, options: { name: string; platform?: Project['platforms']; device?: Project['devices']; lang?: string }) => {
      const created = await createProject({
        home,
        workspace: ref.workspace,
        slug: ref.slug,
        name: options.name,
        platforms: options.platform,
        devices: options.device,
        contentLanguage: options.lang,
      });
      print({ project: created, path: projectDir(home, created.workspace, created.slug) });
    });
}
