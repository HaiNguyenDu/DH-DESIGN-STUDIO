import { InvalidArgumentError, type Command } from 'commander';

export interface ProjectRef {
  workspace: string;
  slug: string;
}

export const list = <T extends string>(allowed: readonly T[], what: string) => (value: string): T[] =>
  value.split(',').map((item) => {
    const entry = item.trim();
    if (!(allowed as readonly string[]).includes(entry)) throw new InvalidArgumentError(`${what} "${entry}" không hợp lệ, chọn trong: ${allowed.join(', ')}`);
    return entry as T;
  });

export function parseProjectRef(ref: string): ProjectRef {
  const [workspace, slug, ...rest] = ref.split('/');
  if (!workspace || !slug || rest.length > 0) throw new InvalidArgumentError('Tham chiếu project có dạng <workspace>/<project>');
  return { workspace, slug };
}

export const refText = (ref: ProjectRef) => `${ref.workspace}/${ref.slug}`;

/** Mọi lệnh luôn in JSON; `--json` được nhận để khớp docs/04 mục 6. */
export const withJson = (command: Command) => command.option('--json', 'In JSON (luôn bật)');
