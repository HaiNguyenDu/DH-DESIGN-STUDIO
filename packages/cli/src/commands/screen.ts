import { join } from 'node:path';
import type { Command } from 'commander';
import { DeviceId, type Screen } from '@studio/contract';
import { createScreen } from '@studio/core';
import { parseProjectRef, refText, withJson, type ProjectRef } from '../args.js';
import { requireProjectDir } from '../backend/local-project.js';
import { CliError, EXIT_INVALID } from '../errors.js';
import type { CommandContext } from '../io.js';

const collect = (value: string, previous: string[]) => [...previous, value];

/** `het-gio:Hết giờ` → `{ id: 'het-gio', name: 'Hết giờ' }`. Dạng id do `ScreenSchema` kiểm. */
function parseState(spec: string): { id: string; name: string } {
  const at = spec.indexOf(':');
  const id = at < 0 ? '' : spec.slice(0, at).trim();
  const name = at < 0 ? '' : spec.slice(at + 1).trim();
  if (!id || !name) throw new CliError('INVALID_DATA', `--state "${spec}" sai dạng, cần <id>:<tên>, ví dụ het-gio:"Hết giờ"`, EXIT_INVALID, { issues: [{ path: '--state', message: spec }] });
  return { id, name };
}

export function registerScreen(program: Command, { home, print }: CommandContext): void {
  const screen = program.command('screen').description('Màn hình');
  withJson(screen.command('create').description('Tạo screens/<mã>/ theo khung docs/03 mục 6.1 (không ghi đè màn đã có)'))
    .argument('<ref>', '<workspace>/<project>', parseProjectRef)
    .argument('<code>', 'Mã màn, ví dụ S07')
    .requiredOption('--name <name>', 'Tên màn')
    .requiredOption('--section <id>', 'Section (có trong project.json)')
    .option('--device <id>', `Thiết bị (${DeviceId.options.join(', ')}), mặc định là defaultDevice của project`)
    .option('--state <id:name>', 'Trạng thái của màn, lặp lại được: --state het-gio:"Hết giờ"', collect, [] as string[])
    .action(async (ref: ProjectRef, code: string, options: { name: string; section: string; device?: string; state: string[] }) => {
      const projectDir = await requireProjectDir(home, ref);
      const created = await createScreen({
        projectDir,
        code,
        name: options.name,
        section: options.section,
        ...(options.device !== undefined && { device: options.device as Screen['device'] }),
        states: options.state.map(parseState),
      });
      const dir = join('screens', code);
      print({
        project: refText(ref),
        screen: created,
        files: ['index.html', ...created.states.map((state) => state.file), 'screen.css', 'screen.json'].map((file) => join(dir, file)),
      });
    });
}
