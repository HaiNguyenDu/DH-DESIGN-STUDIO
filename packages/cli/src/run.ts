import { Command, CommanderError } from 'commander';
import { registerCheck } from './commands/check.js';
import { registerComments } from './commands/comments.js';
import { registerDoctor } from './commands/doctor.js';
import { registerProject } from './commands/project.js';
import { registerReview } from './commands/review.js';
import { registerScreen } from './commands/screen.js';
import { registerSnap } from './commands/snap.js';
import { registerStatus } from './commands/status.js';
import { registerTokens } from './commands/tokens.js';
import { registerWorkspace } from './commands/workspace.js';
import { EXIT_USAGE, toFailure } from './errors.js';
import { createContext, processIo, type CliIo, type CommandContext } from './io.js';

export type { CliIo } from './io.js';

function buildProgram(io: CliIo, ctx: CommandContext): Command {
  const program = new Command('studio')
    .description('Design Studio CLI')
    .showHelpAfterError(false)
    .exitOverride()
    .configureOutput({ writeOut: io.stdout, writeErr: () => {}, outputError: () => {} });
  registerWorkspace(program, ctx);
  registerProject(program, ctx);
  registerTokens(program, ctx);
  registerCheck(program, ctx);
  registerSnap(program, ctx);
  registerStatus(program, ctx);
  registerComments(program, ctx);
  registerReview(program, ctx);
  registerScreen(program, ctx);
  registerDoctor(program, ctx);
  return program;
}

/** Chạy `studio` với `argv` (không gồm node và tên file). Trả mã thoát; JSON thành công ra stdout, JSON lỗi ra stderr. */
export async function run(argv: string[], io: CliIo = processIo): Promise<number> {
  const fail = (code: string, message: string, exit: number, extra: Record<string, unknown> = {}) => {
    io.stderr(`${JSON.stringify({ error: { code, message, ...extra } }, null, 2)}\n`);
    return exit;
  };

  try {
    await buildProgram(io, createContext(io)).parseAsync(argv, { from: 'user' });
    return 0;
  } catch (error) {
    if (error instanceof CommanderError) {
      return error.exitCode === 0 ? 0 : fail('USAGE', error.message, EXIT_USAGE);
    }
    const failure = toFailure(error);
    return fail(failure.code, failure.message, failure.exit, failure.extra);
  }
}
