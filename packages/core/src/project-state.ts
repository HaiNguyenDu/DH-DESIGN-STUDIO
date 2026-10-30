import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileSchemas, type Comment, type FileError, type Project, type Screen, type System } from '@studio/contract';
import { isTempPath } from './atomic-write.js';
import { schemaNameFor } from './file-kinds.js';

const IGNORED_DIRS = new Set(['.studio', '.git']);

const joinPath = (path: PropertyKey[]) => path.map(String).join('.');

/**
 * Bản trong bộ nhớ của một project: với mỗi file JSON có schema, giữ bản hợp lệ gần nhất và danh sách lỗi
 * của lần đọc cuối. File hỏng hoặc ghi dở không làm mất bản đã có.
 */
export class ProjectState {
  readonly #valid = new Map<string, unknown>();
  readonly #errors = new Map<string, FileError[]>();

  constructor(
    readonly workspace: string,
    readonly slug: string,
    readonly dir: string,
  ) {}

  get ref(): string {
    return `${this.workspace}/${this.slug}`;
  }

  get project(): Project | undefined {
    return this.#valid.get('project.json') as Project | undefined;
  }

  get system(): System | undefined {
    return this.#valid.get('system/system.json') as System | undefined;
  }

  screens(): Screen[] {
    return this.#byPrefix<Screen>('screens/').sort((a, b) => a.code.localeCompare(b.code));
  }

  /** Bản hợp lệ gần nhất của một file JSON có schema. */
  file<T>(rel: string): T | undefined {
    return this.#valid.get(rel) as T | undefined;
  }

  /** Bản hợp lệ gần nhất của mọi file có đường dẫn bắt đầu bằng `prefix`, kèm đường dẫn. */
  entries<T>(prefix: string): [string, T][] {
    return [...this.#valid.entries()].filter(([rel]) => rel.startsWith(prefix)) as [string, T][];
  }

  comments(): Comment[] {
    return this.#byPrefix<Comment>('comments/');
  }

  /** Mọi lỗi hiện có, xếp theo file. */
  errors(): FileError[] {
    return [...this.#errors.entries()].sort(([a], [b]) => a.localeCompare(b)).flatMap(([, list]) => list);
  }

  /** Đọc lại một file JSON. Trả về `true` nếu bản hợp lệ hoặc danh sách lỗi của nó đổi. */
  async refresh(rel: string): Promise<boolean> {
    const name = schemaNameFor(rel);
    if (!name) return false;
    const before = this.#signature(rel);

    let text: string;
    try {
      text = await readFile(join(this.dir, rel), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT' && (error as NodeJS.ErrnoException).code !== 'EISDIR') throw error;
      this.#valid.delete(rel);
      this.#errors.delete(rel);
      return this.#signature(rel) !== before;
    }

    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch (error) {
      this.#errors.set(rel, [{ file: rel, path: '', message: `JSON không hợp lệ: ${(error as Error).message}` }]);
      return this.#signature(rel) !== before;
    }

    const result = fileSchemas[name].safeParse(json);
    if (result.success) {
      this.#valid.set(rel, result.data);
      this.#errors.delete(rel);
    } else {
      this.#errors.set(
        rel,
        result.error.issues.map((issue) => ({ file: rel, path: joinPath(issue.path), message: issue.message })),
      );
    }
    return this.#signature(rel) !== before;
  }

  /** Đọc lại mọi file JSON có schema của project. Trả về `true` nếu có gì đổi. */
  async rescan(): Promise<boolean> {
    const found = new Set(await listJsonFiles(this.dir));
    let changed = false;
    for (const rel of [...this.#valid.keys(), ...this.#errors.keys(), ...found]) {
      if (await this.refresh(rel)) changed = true;
    }
    return changed;
  }

  #byPrefix<T>(prefix: string): T[] {
    return [...this.#valid.entries()].filter(([rel]) => rel.startsWith(prefix)).map(([, value]) => value as T);
  }

  #signature(rel: string): string {
    return JSON.stringify([this.#valid.get(rel), this.#errors.get(rel)]);
  }
}

async function listJsonFiles(dir: string, prefix = ''): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(join(dir, prefix), { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (isTempPath(rel) || entry.name.startsWith('.') || IGNORED_DIRS.has(entry.name)) continue;
    if (entry.isDirectory()) out.push(...(await listJsonFiles(dir, rel)));
    else if (entry.name.endsWith('.json') && schemaNameFor(rel)) out.push(rel);
  }
  return out;
}
