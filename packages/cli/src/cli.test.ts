import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, realpath, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { ProjectSchema, WorkspaceSchema } from '@studio/contract';
import { buildProjectTokens } from '@studio/tokens';
import { validateProjectDir } from '../../core/test/validate-project.js';
import { run } from './run.js';

const execFileAsync = promisify(execFile);
const BIN = resolve(import.meta.dirname, '../dist/bin.js');

let home: string;
beforeEach(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), 'studio-cli-')));
});
afterEach(() => rm(home, { recursive: true, force: true }));

interface Result {
  code: number;
  stdout: string;
  stderr: string;
}

async function studio(...argv: string[]): Promise<Result> {
  let stdout = '';
  let stderr = '';
  const code = await run(argv, { env: { STUDIO_HOME: home }, stdout: (text) => (stdout += text), stderr: (text) => (stderr += text) });
  return { code, stdout, stderr };
}

const exists = (path: string) => stat(path).then(() => true, () => false);

describe('AC25: studio workspace create', () => {
  it('tạo workspace theo hợp đồng và in JSON ra stdout', async () => {
    const result = await studio('workspace', 'create', 'starnest', '--name', 'Starnest');
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    const out = JSON.parse(result.stdout) as { workspace: unknown; path: string };
    expect(WorkspaceSchema.parse(out.workspace)).toMatchObject({ slug: 'starnest', name: 'Starnest' });
    expect(out.path).toBe(join(home, 'workspaces', 'starnest'));
    expect(WorkspaceSchema.parse(JSON.parse(await readFile(join(out.path, 'workspace.json'), 'utf8')))).toEqual(out.workspace);
    expect(await readdir(join(out.path, 'projects'))).toEqual([]);
  });

  it('slug trùng: lỗi JSON ra stderr, mã thoát 4, workspace cũ không đổi', async () => {
    await studio('workspace', 'create', 'starnest', '--name', 'Starnest');
    const before = await readFile(join(home, 'workspaces/starnest/workspace.json'), 'utf8');
    const result = await studio('workspace', 'create', 'starnest', '--name', 'Tên khác');
    expect(result.code).toBe(4);
    expect(result.stdout).toBe('');
    expect(JSON.parse(result.stderr)).toEqual({ error: { code: 'SLUG_CONFLICT', message: expect.stringContaining('starnest') } });
    expect(await readFile(join(home, 'workspaces/starnest/workspace.json'), 'utf8')).toBe(before);
  });

  it('thiếu --name hoặc slug không hợp lệ: lỗi JSON, mã thoát khác 0', async () => {
    const missing = await studio('workspace', 'create', 'starnest');
    expect(missing.code).toBe(1);
    expect(JSON.parse(missing.stderr).error.code).toBe('USAGE');

    const invalid = await studio('workspace', 'create', '!!!', '--name', 'Sai');
    expect(invalid.code).toBe(4);
    expect(JSON.parse(invalid.stderr).error.code).toBe('INVALID_NAME');
    expect(await exists(join(home, 'workspaces', '!!!'))).toBe(false);
  });
});

describe('AC25: studio project create', () => {
  beforeEach(async () => {
    await studio('workspace', 'create', 'starnest', '--name', 'Starnest');
  });

  it('tạo thư mục đúng hợp đồng và mọi file sinh ra đều qua schema', async () => {
    const result = await studio('project', 'create', 'starnest/hoc-lai', '--name', 'Học lái', '--platform', 'android', '--device', 'android-medium', '--lang', 'vi');
    expect(result.code).toBe(0);
    const out = JSON.parse(result.stdout) as { project: unknown; path: string };
    const project = ProjectSchema.parse(out.project);
    expect(project).toMatchObject({ slug: 'hoc-lai', workspace: 'starnest', platforms: ['android'], devices: ['android-medium'], defaultDevice: 'android-medium', contentLanguage: 'vi', themes: ['light', 'dark'] });
    const dir = out.path;
    expect(dir).toBe(join(home, 'workspaces/starnest/projects/hoc-lai'));
    expect(ProjectSchema.parse(JSON.parse(await readFile(join(dir, 'project.json'), 'utf8')))).toEqual(project);

    for (const file of ['project.json', 'system/base.css', 'system/tokens.css', 'system/tokens.contrast.json', 'tokens/tokens.resolver.json', 'tokens/tokens.json', 'tokens/themes/light.tokens.json', 'tokens/themes/dark.tokens.json', '.gitignore']) {
      expect(await exists(join(dir, file)), file).toBe(true);
    }

    const { checked, problems } = await validateProjectDir(dir);
    expect(problems).toEqual([]);
    expect(checked).toEqual(expect.arrayContaining(['project.json', 'tokens/tokens.resolver.json', 'tokens/tokens.json', 'tokens/themes/light.tokens.json', 'tokens/themes/dark.tokens.json', 'system/tokens.contrast.json']));

    // tokens.css đã build đúng từ token mẫu, có cả hai theme.
    const css = await readFile(join(dir, 'system/tokens.css'), 'utf8');
    expect(css).toBe((await buildProjectTokens(dir)).css);
    expect(css).toContain(':root[data-theme="light"]');
    expect(css).toContain(':root[data-theme="dark"]');

    expect((await readFile(join(dir, '.gitignore'), 'utf8')).split('\n')).toEqual(expect.arrayContaining(['.studio/', 'exports/']));
    expect(await readdir(join(home, 'workspaces/starnest/projects'))).toEqual(['hoc-lai']);
  });

  it('nhận nhiều nền tảng và thiết bị, thiết bị đầu là mặc định', async () => {
    const result = await studio('project', 'create', 'starnest/hai-nen', '--name', 'Hai nền', '--platform', 'android,ios', '--device', 'ios-standard,android-medium');
    expect(result.code).toBe(0);
    const out = JSON.parse(result.stdout) as { project: unknown; path: string };
    expect(ProjectSchema.parse(out.project)).toMatchObject({ platforms: ['android', 'ios'], devices: ['ios-standard', 'android-medium'], defaultDevice: 'ios-standard' });
    expect((await validateProjectDir(out.path)).problems).toEqual([]);
  });

  it('slug trùng: lỗi JSON ra stderr, mã thoát 4, project cũ không đổi', async () => {
    const first = JSON.parse((await studio('project', 'create', 'starnest/hoc-lai', '--name', 'Học lái')).stdout) as { path: string };
    const before = await readFile(join(first.path, 'project.json'), 'utf8');
    const result = await studio('project', 'create', 'starnest/hoc-lai', '--name', 'Học lái bản hai');
    expect(result.code).toBe(4);
    expect(result.stdout).toBe('');
    expect(JSON.parse(result.stderr)).toEqual({ error: { code: 'SLUG_CONFLICT', message: expect.stringContaining('hoc-lai') } });
    expect(await readFile(join(first.path, 'project.json'), 'utf8')).toBe(before);
    expect(await readdir(join(home, 'workspaces/starnest/projects'))).toEqual(['hoc-lai']);
  });

  it('workspace không có: mã thoát 3', async () => {
    const result = await studio('project', 'create', 'khong-co/app', '--name', 'App');
    expect(result.code).toBe(3);
    expect(JSON.parse(result.stderr).error.code).toBe('WORKSPACE_NOT_FOUND');
  });

  it.each([
    ['tham chiếu thiếu workspace', ['project', 'create', 'app', '--name', 'App']],
    ['thiết bị lạ', ['project', 'create', 'starnest/app', '--name', 'App', '--device', 'galaxy']],
    ['nền tảng lạ', ['project', 'create', 'starnest/app', '--name', 'App', '--platform', 'windows']],
    ['thiếu --name', ['project', 'create', 'starnest/app']],
    ['lệnh lạ', ['project', 'delete', 'starnest/app']],
  ])('sai cú pháp (%s): lỗi JSON, mã thoát 1, không tạo gì', async (_what, argv) => {
    const result = await studio(...argv);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
    expect(JSON.parse(result.stderr).error.code).toBe('USAGE');
    expect(await readdir(join(home, 'workspaces/starnest/projects'))).toEqual([]);
  });
});

describe('AC25: bin `studio` chạy độc lập, không cần server', () => {
  it('tiến trình thật với STUDIO_HOME tạm: in JSON, và slug trùng thoát khác 0', async () => {
    const env = { ...process.env, STUDIO_HOME: home };
    const node = (...args: string[]) => execFileAsync(process.execPath, [BIN, ...args], { env });

    const created = await node('workspace', 'create', 'starnest', '--name', 'Starnest');
    expect(JSON.parse(created.stdout).workspace.slug).toBe('starnest');
    const project = await node('project', 'create', 'starnest/app', '--name', 'App', '--json');
    expect(JSON.parse(project.stdout).project.slug).toBe('app');
    expect((await validateProjectDir(join(home, 'workspaces/starnest/projects/app'))).problems).toEqual([]);

    const duplicate = await node('project', 'create', 'starnest/app', '--name', 'App').catch((error: { code: number; stderr: string }) => error);
    expect(duplicate).toMatchObject({ code: 4 });
    expect(JSON.parse((duplicate as { stderr: string }).stderr).error.code).toBe('SLUG_CONFLICT');
  });
});
