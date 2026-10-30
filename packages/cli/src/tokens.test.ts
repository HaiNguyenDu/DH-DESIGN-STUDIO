import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { TokensContrastSchema } from '@studio/contract';
import { buildProjectTokens } from '@studio/tokens';
import { REF, WS, cleanup, makeHome, readText, studio } from '../test/helpers.js';

let home: string;
let dir: string;
beforeEach(async () => {
  ({ home, projectDir: dir } = await makeHome());
});
afterEach(() => cleanup(home));

const CSS = 'system/tokens.css';
const CONTRAST = 'system/tokens.contrast.json';

describe('AC1: studio tokens build', () => {
  it('ghi tokens.css và tokens.contrast.json khớp từng byte với buildProjectTokens, in đường dẫn và theme', async () => {
    // File cũ bị thay bằng nội dung lạ, để thấy lệnh thật sự ghi lại chứ không đọc file có sẵn.
    await writeFile(join(dir, CSS), 'cũ');
    await writeFile(join(dir, CONTRAST), 'cũ');

    const result = await studio(home, ['tokens', 'build', REF, '--json']);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.out).toEqual({ project: REF, themes: ['light', 'dark'], files: { css: join(dir, CSS), contrast: join(dir, CONTRAST) } });

    const built = await buildProjectTokens(dir);
    const css = await readText(dir, CSS);
    expect(css).toBe(built.css);
    expect(await readText(dir, CONTRAST)).toBe(built.contrastJson);
    expect(css).toContain(':root[data-theme="light"]');
    expect(css).toContain(':root[data-theme="dark"]');
    expect(css).toContain('--color-text-primary');
  });

  it('tokens.contrast.json có tỉ lệ của mọi cặp trong $extensions["studio.pairs"] cho từng theme', async () => {
    await studio(home, ['tokens', 'build', REF, '--json']);
    const base = JSON.parse(await readText(dir, 'tokens/tokens.json')) as { $extensions: { 'studio.pairs': { fg: string; bg: string; kind: string }[] } };
    const pairs = base.$extensions['studio.pairs'];
    expect(pairs.length).toBeGreaterThan(0);

    const contrast = TokensContrastSchema.parse(JSON.parse(await readText(dir, CONTRAST)));
    expect(Object.keys(contrast.themes)).toEqual(['light', 'dark']);
    const path = (alias: string) => alias.slice(1, -1);
    for (const theme of ['light', 'dark'] as const) {
      const entries = contrast.themes[theme] ?? [];
      expect(entries).toHaveLength(pairs.length);
      for (const pair of pairs) {
        const entry = entries.find((candidate) => candidate.fg === path(pair.fg) && candidate.bg === path(pair.bg) && candidate.kind === pair.kind);
        expect(entry, `${theme}: ${pair.fg} trên ${pair.bg}`).toBeDefined();
        expect(entry?.ratio).toBeGreaterThanOrEqual(1);
      }
    }
  });
});

describe('AC2/AC21: studio tokens build, mã thoát', () => {
  const stale = async () => {
    await writeFile(join(dir, CSS), 'cũ-css');
    await writeFile(join(dir, CONTRAST), 'cũ-contrast');
  };
  const expectUntouched = async () => {
    expect(await readText(dir, CSS)).toBe('cũ-css');
    expect(await readText(dir, CONTRAST)).toBe('cũ-contrast');
  };
  const editBase = async (edit: (json: Record<string, any>) => void) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const file = join(dir, 'tokens/tokens.json');
    const json = JSON.parse(await readFile(file, 'utf8'));
    edit(json);
    await writeFile(file, JSON.stringify(json, null, 2));
  };

  it('token thiếu $type: mã 4, stderr có issues[{path,message}], hai file giữ nguyên', async () => {
    await stale();
    await editBase((json) => {
      delete json.color.neutral['100'].$type;
    });
    const result = await studio(home, ['tokens', 'build', REF, '--json']);
    expect(result.code).toBe(4);
    expect(result.stdout).toBe('');
    expect(result.err).toEqual({ error: { code: 'INVALID_DATA', message: expect.any(String), issues: expect.any(Array) } });
    expect(result.err.error.issues.length).toBeGreaterThan(0);
    for (const issue of result.err.error.issues) expect(issue).toEqual({ path: expect.any(String), message: expect.any(String) });
    expect(result.err.error.issues.some((issue: { path: string }) => issue.path.includes('neutral'))).toBe(true);
    await expectUntouched();
  });

  it('hex sai: mã 4, hai file giữ nguyên', async () => {
    await stale();
    await editBase((json) => {
      json.color.neutral['100'].$value = '#GGGGGG';
    });
    const result = await studio(home, ['tokens', 'build', REF, '--json']);
    expect(result.code).toBe(4);
    expect(result.err.error.code).toBe('INVALID_DATA');
    expect(result.err.error.issues.length).toBeGreaterThan(0);
    await expectUntouched();
  });

  it('tham chiếu token không có: mã 4, hai file giữ nguyên', async () => {
    await stale();
    await editBase((json) => {
      json.color.neutral['100'].$value = '{color.khong.co}';
    });
    const result = await studio(home, ['tokens', 'build', REF, '--json']);
    expect(result.code).toBe(4);
    await expectUntouched();
  });

  it('project không tồn tại: mã 3; workspace không tồn tại: mã 3', async () => {
    const project = await studio(home, ['tokens', 'build', `${WS}/khong-co`, '--json']);
    expect(project.code).toBe(3);
    expect(project.err.error.code).toBe('PROJECT_NOT_FOUND');
    const workspace = await studio(home, ['tokens', 'build', 'khong-co/app', '--json']);
    expect(workspace.code).toBe(3);
    expect(workspace.err.error.code).toBe('WORKSPACE_NOT_FOUND');
  });

  it('thiếu hoặc sai tham chiếu project: mã 1, không ghi gì', async () => {
    await stale();
    for (const argv of [['tokens', 'build'], ['tokens', 'build', 'chi-co-workspace'], ['tokens', 'build', 'a/b/c'], ['tokens', 'compile', REF]]) {
      const result = await studio(home, argv);
      expect(result.code, argv.join(' ')).toBe(1);
      expect(result.err.error.code).toBe('USAGE');
    }
    await expectUntouched();
  });
});
