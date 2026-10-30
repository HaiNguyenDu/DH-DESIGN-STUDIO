import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { z } from 'zod';
import { afterEach, describe, expect, it } from 'vitest';
import { ProjectSchema, fileSchemas, type FileSchemaName } from '@studio/contract';
import { buildProjectTokens } from '@studio/tokens';
import { generatePerfProject } from '../../../scripts/gen-perf-project.mjs';
import { listFiles, schemaFor, validateProjectDir } from '../test/validate-project.js';

const repoRoot = resolve(import.meta.dirname, '../../..');
const fixturesDir = join(repoRoot, 'fixtures');
const sample = join(fixturesDir, 'sample-project');
const readJson = async (file: string) => JSON.parse(await readFile(file, 'utf8'));
const exists = (path: string) => stat(path).then(() => true, () => false);

describe('AC8: mọi JSON trong fixtures/ qua schema tương ứng', () => {
  it('sample-project: mọi file JSON qua schema, không file nào thiếu schema', async () => {
    const { checked, problems } = await validateProjectDir(sample);
    expect(problems).toEqual([]);
    expect(checked.length).toBeGreaterThan(20);
  });

  it('duyệt toàn bộ fixtures/ (trừ invalid/ và perf-project/ sinh ra): mỗi JSON có schema và qua', async () => {
    const files = await listFiles(fixturesDir, (rel) => rel.startsWith('invalid') || rel.startsWith('perf-project'));
    const jsonFiles = files.filter((file) => file.endsWith('.json'));
    expect(jsonFiles.length).toBeGreaterThan(0);
    for (const file of jsonFiles) {
      // Fixtures shaped like a STUDIO_HOME (lan-sample): paths count from the workspace or project folder.
      const rel = relative(sample, file).replace(/^.*\/workspaces\/[^/]+\/(?:projects\/[^/]+\/)?/, '');
      const name = schemaFor(rel);
      expect(name, `${rel} không có schema ứng với nó`).toBeDefined();
      const result = fileSchemas[name as FileSchemaName].safeParse(await readJson(file));
      expect(result.success, `${rel}: ${result.success ? '' : JSON.stringify(result.error.issues)}`).toBe(true);
    }
  });

  describe('fixtures/invalid bị từ chối với path đúng', () => {
    type Entry = { file: string; schema: FileSchemaName; problem: 'schema' | 'json'; issuePath?: (string | number)[] };
    const manifest = async () => (await readJson(join(fixturesDir, 'invalid/manifest.json'))) as Entry[];

    it('manifest liệt kê mọi file JSON sai cố ý, không sót', async () => {
      const listed = (await manifest()).map((entry) => entry.file).sort();
      const onDisk = (await listFiles(join(fixturesDir, 'invalid'))).map((file) => relative(join(fixturesDir, 'invalid'), file)).filter((rel) => rel !== 'manifest.json').sort();
      expect(listed).toEqual(onDisk);
    });

    it('mỗi file sai bị từ chối, lỗi báo đúng path dạng mảng của zod', async () => {
      for (const entry of await manifest()) {
        const text = await readFile(join(fixturesDir, 'invalid', entry.file), 'utf8');
        if (entry.problem === 'json') {
          expect(() => JSON.parse(text), entry.file).toThrow();
          continue;
        }
        const result = fileSchemas[entry.schema].safeParse(JSON.parse(text));
        expect(result.success, `${entry.file} phải bị từ chối`).toBe(false);
        const paths = result.error?.issues.map((issue) => issue.path);
        expect(paths, entry.file).toContainEqual(entry.issuePath);
      }
    });

    it('states[1].file sai kiểu: path là mảng ["states", 1, "file"] và chuỗi "states[1].file"', async () => {
      const data = await readJson(join(fixturesDir, 'invalid/screen-state-file-type/screens/S07/screen.json'));
      const result = fileSchemas.screen.safeParse(data);
      expect(result.success).toBe(false);
      const issue = result.error?.issues.find((candidate) => candidate.path.join() === 'states,1,file');
      expect(issue?.path).toEqual(['states', 1, 'file']);
      expect(z.core.toDotPath(issue?.path ?? [])).toBe('states[1].file');
    });

    it('fixtures hợp lệ sửa đúng một chỗ thì bị từ chối ở đúng chỗ đó', async () => {
      const screen = await readJson(join(sample, 'screens/S05/screen.json'));
      screen.states[0].file = 123;
      const result = fileSchemas.screen.safeParse(screen);
      expect(result.error?.issues.map((issue) => issue.path)).toContainEqual(['states', 0, 'file']);
    });
  });
});

describe('AC9: sample-project', () => {
  const dirs = ['assets', 'comments', 'data', 'flows', 'reviews', 'screens', 'system', 'tokens'];
  const files = ['project.json', 'brief.md', 'spec.md', 'decisions.md', 'assets/SOURCES.json', 'data/fixtures.json', 'data/glossary.json', 'flows/flows.json', 'system/base.css', 'system/components.css', 'system/tokens.css', 'system/tokens.contrast.json', 'system/system.json'];

  it('có cấu trúc thư mục theo docs/03 mục 1', async () => {
    for (const dir of dirs) expect((await stat(join(sample, dir))).isDirectory(), dir).toBe(true);
    for (const file of files) expect(await exists(join(sample, file)), file).toBe(true);
  });

  it('có 12 frame: mỗi màn có index.html và mỗi trạng thái có file riêng', async () => {
    const screenDirs = (await readdir(join(sample, 'screens'))).sort();
    let frames = 0;
    const ids: string[] = [];
    for (const dir of screenDirs) {
      const screen = await readJson(join(sample, 'screens', dir, 'screen.json'));
      expect(await exists(join(sample, 'screens', dir, 'index.html')), `${dir}/index.html`).toBe(true);
      frames++;
      ids.push(screen.code);
      for (const state of screen.states) {
        expect(await exists(join(sample, 'screens', dir, state.file)), `${dir}/${state.file}`).toBe(true);
        frames++;
        ids.push(`${screen.code}@${state.id}`);
      }
    }
    expect(frames).toBe(12);
    expect(new Set(ids).size).toBe(12);
  });

  it('có ít nhất một frame trạng thái dạng S..@slug', async () => {
    const ids: string[] = [];
    for (const dir of await readdir(join(sample, 'screens'))) {
      const screen = await readJson(join(sample, 'screens', dir, 'screen.json'));
      for (const state of screen.states) ids.push(`${screen.code}@${state.id}`);
    }
    expect(ids.length).toBeGreaterThanOrEqual(1);
    for (const id of ids) expect(id).toMatch(/^S\d{2,3}@[a-z0-9]+(?:-[a-z0-9]+)*$/);
  });

  it('có ít nhất một comment thread', async () => {
    const comments = (await readdir(join(sample, 'comments'))).filter((file) => file.endsWith('.json'));
    expect(comments.length).toBeGreaterThanOrEqual(1);
  });

  it('có reviews/round-01 với round.json', async () => {
    expect(await exists(join(sample, 'reviews/round-01/round.json'))).toBe(true);
  });

  it('project.json khai themes ["light","dark"]', async () => {
    const project = ProjectSchema.parse(await readJson(join(sample, 'project.json')));
    expect(project.themes).toEqual(['light', 'dark']);
  });

  it('có token sáng lẫn tối qua resolver, và builder chạy được cho cả hai', async () => {
    const resolver = await readJson(join(sample, 'tokens/tokens.resolver.json'));
    expect(Object.keys(resolver.modifiers.theme.contexts).sort()).toEqual(['dark', 'light']);
    expect(await exists(join(sample, 'tokens/themes/light.tokens.json'))).toBe(true);
    expect(await exists(join(sample, 'tokens/themes/dark.tokens.json'))).toBe(true);
    const { contrast } = await buildProjectTokens(sample);
    expect(Object.keys(contrast.themes).sort()).toEqual(['dark', 'light']);
  });

  it('màu chính của app mẫu không phải xanh dương gần accent #2B57E0', async () => {
    const { css } = await buildProjectTokens(sample);
    const accents = [...css.matchAll(/--color-accent-default: (#[0-9A-F]{6});/g)].map((match) => match[1] as string);
    expect(accents).toHaveLength(2);
    const [r0, g0, b0] = [0x2b, 0x57, 0xe0];
    for (const hex of accents) {
      const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
      const distance = Math.hypot(r - r0, g - g0, b - b0);
      expect(distance, `${hex} quá gần #2B57E0`).toBeGreaterThan(120);
      expect(b > r + 30 && b > g + 30, `${hex} thiên về xanh dương`).toBe(false);
    }
  });
});

describe('AC10: bộ sinh perf-project', () => {
  let tmp: string | undefined;
  afterEach(async () => {
    if (tmp) await rm(tmp, { recursive: true, force: true });
    tmp = undefined;
  });

  it('sinh vào thư mục tạm đúng 60 frame và mọi file qua schema', async () => {
    tmp = await mkdtemp(join(tmpdir(), 'studio-perf-'));
    const dest = join(tmp, 'perf-project');
    const reported = await generatePerfProject(dest);
    expect(reported).toBe(60);

    let frames = 0;
    for (const dir of await readdir(join(dest, 'screens'))) {
      const screen = await readJson(join(dest, 'screens', dir, 'screen.json'));
      expect(await exists(join(dest, 'screens', dir, 'index.html'))).toBe(true);
      frames += 1 + screen.states.length;
      for (const state of screen.states) expect(await exists(join(dest, 'screens', dir, state.file))).toBe(true);
    }
    expect(frames).toBe(60);

    const { checked, problems } = await validateProjectDir(dest);
    expect(problems).toEqual([]);
    expect(checked.length).toBeGreaterThan(40);
  }, 20_000);

  it('chạy lại vào cùng thư mục cho cùng kết quả và không để file tạm', async () => {
    tmp = await mkdtemp(join(tmpdir(), 'studio-perf-'));
    const dest = join(tmp, 'perf-project');
    await generatePerfProject(dest);
    expect(await generatePerfProject(dest)).toBe(60);
    const leftovers = (await listFiles(dest)).filter((file) => file.endsWith('.studio-tmp'));
    expect(leftovers).toEqual([]);
  }, 20_000);

  it('từ chối thư mục đích không trống và không phải perf-project', async () => {
    tmp = await mkdtemp(join(tmpdir(), 'studio-perf-'));
    const { writeFile } = await import('node:fs/promises');
    await writeFile(join(tmp, 'quan-trong.txt'), 'dữ liệu');
    await expect(generatePerfProject(tmp)).rejects.toThrow(/không ghi đè/);
    expect(await readFile(join(tmp, 'quan-trong.txt'), 'utf8')).toBe('dữ liệu');
  });

  it('đầu ra mặc định fixtures/perf-project được gitignore', async () => {
    const gitignore = await readFile(join(repoRoot, '.gitignore'), 'utf8');
    expect(gitignore.split('\n')).toContain('fixtures/perf-project');
  });

  it('npm run fixtures:perf trỏ tới bộ sinh', async () => {
    const pkg = await readJson(join(repoRoot, 'package.json'));
    expect(pkg.scripts['fixtures:perf']).toContain('scripts/gen-perf-project.mjs');
  });
});
