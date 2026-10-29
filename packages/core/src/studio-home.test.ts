import { execFile } from 'node:child_process';
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createProject, createWorkspace, projectDir, resolveStudioHome, workspaceDir } from './index.js';
import { validateProjectDir } from '../test/validate-project.js';

const run = promisify(execFile);
const coreDist = pathToFileURL(resolve(import.meta.dirname, '../dist/index.js')).href;
const listing = (path: string) => readdir(path).then((names) => names.sort(), () => null);

let tmp: string;
beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'studio-home-'));
});
afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

describe('AC11: STUDIO_HOME', () => {
  it('mặc định là ~/DesignStudio', () => {
    expect(resolveStudioHome({}, '/home/u')).toBe('/home/u/DesignStudio');
    expect(resolveStudioHome({}, undefined)).toBe(join(homedir(), 'DesignStudio'));
  });

  it('biến rỗng hay chỉ có khoảng trắng coi như không đặt', () => {
    expect(resolveStudioHome({ STUDIO_HOME: '  ' }, '/home/u')).toBe('/home/u/DesignStudio');
  });

  it('STUDIO_HOME ghi đè mặc định, hỗ trợ ~ và đường dẫn tương đối', () => {
    expect(resolveStudioHome({ STUDIO_HOME: '/data/studio' }, '/home/u')).toBe('/data/studio');
    expect(resolveStudioHome({ STUDIO_HOME: '~/Mine' }, '/home/u')).toBe('/home/u/Mine');
    expect(resolveStudioHome({ STUDIO_HOME: 'rel/dir' }, '/home/u')).toBe(resolve('rel/dir'));
  });

  it('đọc process.env khi không truyền env', () => {
    const previous = process.env.STUDIO_HOME;
    process.env.STUDIO_HOME = tmp;
    try {
      expect(resolveStudioHome()).toBe(tmp);
    } finally {
      if (previous === undefined) delete process.env.STUDIO_HOME;
      else process.env.STUDIO_HOME = previous;
    }
  });

  it('ghi workspace và project vào workspaces/<ws>/projects/<slug>/ trong STUDIO_HOME', async () => {
    const home = resolveStudioHome({ STUDIO_HOME: tmp });
    await createWorkspace({ home, name: 'Starnest' });
    await createProject({ home, workspace: 'starnest', name: 'Học lái ô tô' });
    const dir = projectDir(home, 'starnest', 'hoc-lai-o-to');
    expect(dir).toBe(join(tmp, 'workspaces', 'starnest', 'projects', 'hoc-lai-o-to'));
    expect((await stat(join(workspaceDir(home, 'starnest'), 'workspace.json'))).isFile()).toBe(true);
    expect((await stat(join(dir, 'project.json'))).isFile()).toBe(true);
    const { problems } = await validateProjectDir(dir);
    expect(problems).toEqual([]);
  });

  it('tiến trình con với STUDIO_HOME trỏ vào thư mục tạm: ghi vào đó, không tạo gì ở ~/DesignStudio', async () => {
    const fakeHome = join(tmp, 'fake-home');
    const studioHome = join(tmp, 'studio');
    const realDefault = join(homedir(), 'DesignStudio');
    const before = await listing(realDefault);
    const script = `
      import { createWorkspace, createProject, resolveStudioHome } from ${JSON.stringify(coreDist)};
      const home = resolveStudioHome();
      await createWorkspace({ home, name: 'Starnest' });
      await createProject({ home, workspace: 'starnest', name: 'Đường trường' });
      console.log(home);
    `;
    const { stdout } = await run(process.execPath, ['--input-type=module', '-e', script], {
      cwd: tmp,
      env: { ...process.env, HOME: fakeHome, USERPROFILE: fakeHome, STUDIO_HOME: studioHome },
    });
    expect(stdout.trim()).toBe(studioHome);
    expect(await listing(join(studioHome, 'workspaces', 'starnest', 'projects'))).toEqual(['duong-truong']);
    expect(await listing(join(fakeHome, 'DesignStudio'))).toBeNull();
    expect(await listing(realDefault)).toEqual(before);
  });

  it('tiến trình con không đặt STUDIO_HOME dùng $HOME/DesignStudio (HOME giả)', async () => {
    const fakeHome = join(tmp, 'fake-home');
    const env = { ...process.env, HOME: fakeHome, USERPROFILE: fakeHome };
    delete env.STUDIO_HOME;
    const { stdout } = await run(process.execPath, ['--input-type=module', '-e', `import { resolveStudioHome } from ${JSON.stringify(coreDist)}; console.log(resolveStudioHome());`], { cwd: tmp, env });
    expect(stdout.trim()).toBe(join(fakeHome, 'DesignStudio'));
  });
});
