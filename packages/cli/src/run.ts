import { Command, CommanderError, InvalidArgumentError } from 'commander';
import { DeviceId, Platform, type Project } from '@studio/contract';
import { StudioError, createProject, createWorkspace, projectDir, resolveStudioHome, workspaceDir, type StudioErrorCode } from '@studio/core';
import { ZodError } from 'zod';

export interface CliIo {
  env: NodeJS.ProcessEnv;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

const processIo: CliIo = {
  env: process.env,
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
};

/** Mã thoát theo docs/04 mục 6: 1 sai cú pháp, 3 không tìm thấy, 4 dữ liệu không hợp lệ. */
const EXIT_USAGE = 1;
const EXIT_NOT_FOUND = 3;
const EXIT_INVALID = 4;

const EXIT_BY_CODE: Partial<Record<StudioErrorCode, number>> = {
  INVALID_NAME: EXIT_INVALID,
  SLUG_CONFLICT: EXIT_INVALID,
  WORKSPACE_NOT_FOUND: EXIT_NOT_FOUND,
  PROJECT_NOT_FOUND: EXIT_NOT_FOUND,
  FRAME_NOT_FOUND: EXIT_NOT_FOUND,
  SNAPSHOT_NOT_FOUND: EXIT_NOT_FOUND,
  INVALID_THEME: EXIT_INVALID,
};

const list = <T extends string>(allowed: readonly T[], what: string) => (value: string): T[] =>
  value.split(',').map((item) => {
    const entry = item.trim();
    if (!(allowed as readonly string[]).includes(entry)) throw new InvalidArgumentError(`${what} "${entry}" không hợp lệ, chọn trong: ${allowed.join(', ')}`);
    return entry as T;
  });

function parseProjectRef(ref: string): { workspace: string; slug: string } {
  const [workspace, slug, ...rest] = ref.split('/');
  if (!workspace || !slug || rest.length > 0) throw new InvalidArgumentError('Tham chiếu project có dạng <workspace>/<project>');
  return { workspace, slug };
}

function buildProgram(io: CliIo, print: (value: unknown) => void): Command {
  const program = new Command('studio')
    .description('Design Studio CLI')
    .showHelpAfterError(false)
    .exitOverride()
    .configureOutput({ writeOut: io.stdout, writeErr: () => {}, outputError: () => {} });

  // Mọi lệnh luôn in JSON; `--json` được nhận để khớp docs/04 mục 6.
  const withJson = (command: Command) => command.option('--json', 'In JSON (luôn bật)');

  const workspace = program.command('workspace').description('Quản lý workspace');
  withJson(workspace.command('create').description('Tạo workspace'))
    .argument('<slug>', 'Slug của workspace')
    .requiredOption('--name <name>', 'Tên hiển thị')
    .action(async (slug: string, options: { name: string }) => {
      const home = resolveStudioHome(io.env);
      const created = await createWorkspace({ home, name: options.name, slug });
      print({ workspace: created, path: workspaceDir(home, created.slug) });
    });

  const project = program.command('project').description('Quản lý project');
  withJson(project.command('create').description('Tạo project theo khuôn mẫu'))
    .argument('<ref>', '<workspace>/<slug>', parseProjectRef)
    .requiredOption('--name <name>', 'Tên hiển thị')
    .option('--platform <list>', 'Nền tảng, cách nhau bởi dấu phẩy', list(Platform.options, 'Nền tảng'))
    .option('--device <list>', 'Thiết bị, cách nhau bởi dấu phẩy; cái đầu là mặc định', list(DeviceId.options, 'Thiết bị'))
    .option('--lang <code>', 'Ngôn ngữ nội dung')
    .action(async (ref: { workspace: string; slug: string }, options: { name: string; platform?: Project['platforms']; device?: Project['devices']; lang?: string }) => {
      const home = resolveStudioHome(io.env);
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

  return program;
}

/** Chạy `studio` với `argv` (không gồm node và tên file). Trả mã thoát; JSON thành công ra stdout, JSON lỗi ra stderr. */
export async function run(argv: string[], io: CliIo = processIo): Promise<number> {
  const print = (value: unknown) => io.stdout(`${JSON.stringify(value, null, 2)}\n`);
  const fail = (code: string, message: string, exit: number, issues?: unknown) => {
    io.stderr(`${JSON.stringify({ error: { code, message, ...(issues !== undefined && { issues }) } }, null, 2)}\n`);
    return exit;
  };

  try {
    await buildProgram(io, print).parseAsync(argv, { from: 'user' });
    return 0;
  } catch (error) {
    if (error instanceof CommanderError) {
      return error.exitCode === 0 ? 0 : fail('USAGE', error.message, EXIT_USAGE);
    }
    if (error instanceof StudioError) return fail(error.code, error.message, EXIT_BY_CODE[error.code] ?? EXIT_INVALID);
    if (error instanceof ZodError) {
      return fail('INVALID_DATA', 'Dữ liệu không hợp lệ', EXIT_INVALID, error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })));
    }
    return fail('INTERNAL', error instanceof Error ? error.message : String(error), EXIT_USAGE);
  }
}
