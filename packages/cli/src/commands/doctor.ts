import type { Command } from 'commander';
import { withJson } from '../args.js';
import { runDoctor } from '../doctor.js';
import { CliError, EXIT_INVALID } from '../errors.js';
import type { CommandContext } from '../io.js';

export function registerDoctor(program: Command, { io, home, print }: CommandContext): void {
  withJson(program.command('doctor').description('Kiểm môi trường: Node, Chromium, quyền ghi STUDIO_HOME, cổng 4317/4318, font của từng project')).action(async () => {
    const checks = await runDoctor(home, io.doctor);
    const failed = checks.filter((item) => !item.ok);
    if (failed.length > 0) {
      throw new CliError('DOCTOR_FAILED', `${failed.length} mục lỗi: ${failed.map((item) => item.id).join(', ')}`, EXIT_INVALID, { checks });
    }
    print({ ok: true, checks });
  });
}
