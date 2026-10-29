import { readFile, readdir } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { TokenBundleSchema, fileSchemas, type FileSchemaName } from '@studio/contract';
import { readTokenBundle } from '@studio/tokens';

/** Schema ứng với một file JSON trong project, theo đường dẫn tương đối (docs/03 mục 1). */
export function schemaFor(rel: string): FileSchemaName | undefined {
  const path = rel.split(sep).join('/');
  const rules: [RegExp, FileSchemaName][] = [
    [/^workspace\.json$/, 'workspace'],
    [/^project\.json$/, 'project'],
    [/^screens\/[^/]+\/screen\.json$/, 'screen'],
    [/^comments\/[^/]+\.json$/, 'comment'],
    [/^reviews\/[^/]+\/round\.json$/, 'review-round'],
    [/^reviews\/[^/]+\/frames\/[^/]+\.json$/, 'review-frame'],
    [/^tokens\/tokens\.resolver\.json$/, 'tokens-resolver'],
    [/^tokens\/tokens\.json$/, 'tokens-base'],
    [/^tokens\/themes\/[^/]+\.tokens\.json$/, 'tokens-theme'],
    [/^system\/tokens\.contrast\.json$/, 'tokens-contrast'],
    [/^system\/system\.json$/, 'system'],
    [/^data\/fixtures\.json$/, 'fixtures'],
    [/^data\/glossary\.json$/, 'glossary'],
    [/^flows\/flows\.json$/, 'flows'],
    [/^assets\/SOURCES\.json$/, 'sources'],
    [/^figma-plan\.json$/, 'figma-plan'],
  ];
  return rules.find(([pattern]) => pattern.test(path))?.[1];
}

export async function listFiles(dir: string, skip: (rel: string) => boolean = () => false): Promise<string[]> {
  const out: string[] = [];
  const walk = async (current: string) => {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (skip(relative(dir, full))) continue;
      if (entry.isDirectory()) await walk(full);
      else out.push(full);
    }
  };
  await walk(dir);
  return out.sort();
}

export interface FileProblem {
  file: string;
  message: string;
}

/** Kiểm mọi JSON của một project bằng schema tương ứng, cộng luật chéo của bundle token. */
export async function validateProjectDir(dir: string): Promise<{ checked: string[]; problems: FileProblem[] }> {
  const checked: string[] = [];
  const problems: FileProblem[] = [];
  for (const file of await listFiles(dir, (rel) => rel.startsWith('.studio'))) {
    const rel = relative(dir, file);
    if (!rel.endsWith('.json')) continue;
    const name = schemaFor(rel);
    if (!name) {
      problems.push({ file: rel, message: 'không có schema ứng với file JSON này' });
      continue;
    }
    const result = fileSchemas[name].safeParse(JSON.parse(await readFile(file, 'utf8')));
    checked.push(rel);
    if (!result.success) problems.push({ file: rel, message: result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ') });
  }
  const bundle = TokenBundleSchema.safeParse(await readTokenBundle(dir));
  if (!bundle.success) problems.push({ file: 'tokens/', message: bundle.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ') });
  return { checked, problems };
}
