import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const CLI_DIR = resolve(import.meta.dirname, '..');

interface Manifest {
  name: string;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

const readManifest = (dir: string) => JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Manifest;

/** Thư mục của gói `name` theo cách Node tìm: node_modules gần nhất đi lên từ `from`. */
function locate(from: string, name: string): string | undefined {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, 'node_modules', name);
    if (existsSync(join(candidate, 'package.json'))) return realpathSync(candidate);
    if (dirname(dir) === dir) return undefined;
  }
}

/** Mọi gói mà `@studio/cli` kéo vào lúc chạy: dependencies, optionalDependencies và peerDependencies đã cài, đệ quy. */
function runtimeClosure(rootDir: string): Map<string, string> {
  const seen = new Map<string, string>();
  const visit = (dir: string) => {
    const manifest = readManifest(dir);
    for (const name of Object.keys({ ...manifest.peerDependencies, ...manifest.optionalDependencies, ...manifest.dependencies })) {
      const found = locate(dir, name);
      if (!found || seen.has(name)) continue;
      seen.set(name, found);
      visit(found);
    }
  };
  visit(rootDir);
  return seen;
}

const filesUnder = (dir: string): string[] =>
  readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });

describe('AC22: @studio/cli không kéo Nest vào khi chạy khi server tắt', () => {
  it('cây dependency của @studio/cli không có @nestjs/* và không có @studio/server', () => {
    const closure = runtimeClosure(CLI_DIR);
    // Phải duyệt được các gói cần thiết thì kết quả "không có Nest" mới có nghĩa.
    for (const name of ['@studio/renderer', '@studio/checks', '@studio/core', '@studio/tokens', '@studio/contract', 'playwright', 'commander']) {
      expect([...closure.keys()], name).toContain(name);
    }
    expect([...closure.keys()].filter((name) => name.startsWith('@nestjs/'))).toEqual([]);
    expect(closure.has('@studio/server')).toBe(false);
    expect(Object.keys(readManifest(CLI_DIR).dependencies ?? {}).filter((name) => name.startsWith('@nestjs/'))).toEqual([]);
  });

  it('mã nguồn và bản build của CLI cùng các gói @studio nó dùng không import @nestjs hay @studio/server', () => {
    const closure = runtimeClosure(CLI_DIR);
    const own = [join(CLI_DIR, 'src'), join(CLI_DIR, 'dist')].filter(existsSync);
    const studio = [...closure].filter(([name]) => name.startsWith('@studio/')).map(([, dir]) => join(dir, 'dist')).filter(existsSync);
    const offenders = [...own, ...studio]
      .flatMap(filesUnder)
      .filter((file) => /\.(?:ts|js)$/.test(file) && !/\.test\.|\.d\.ts$|\.map$/.test(file))
      .filter((file) => /from\s+['"](?:@nestjs\/|@studio\/server)|import\(\s*['"](?:@nestjs\/|@studio\/server)|require\(\s*['"](?:@nestjs\/|@studio\/server)/.test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
