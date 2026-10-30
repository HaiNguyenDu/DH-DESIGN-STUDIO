import { cp, mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ScreenSchema } from '@studio/contract';
import { createProject } from './project.js';
import { createScreen } from './screen-template.js';
import { createWorkspace } from './workspace.js';
import { projectDir } from './home.js';
import { SAMPLE } from './testing/fake-renderer.js';

describe('createScreen theo khung docs/03 mục 6.1', () => {
  let home: string;
  let dir: string;

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), 'studio-screen-'));
    await createWorkspace({ home, name: 'Starnest', slug: 'starnest' });
    await createProject({ home, workspace: 'starnest', name: 'Học lái xe', slug: 'hoc-lai-xe', sections: [{ id: 'theory', name: 'Lý thuyết' }] });
    dir = projectDir(home, 'starnest', 'hoc-lai-xe');
  });
  afterEach(() => rm(home, { recursive: true, force: true }));

  it('sinh screen.json draft hợp lệ, index.html, screen.css và một file cho mỗi trạng thái', async () => {
    const screen = await createScreen({ projectDir: dir, code: 'S07', name: 'Làm bài thi', section: 'theory', states: [{ id: 'het-gio', name: 'Hết giờ' }] });
    expect((await readdir(join(dir, 'screens/S07'))).sort()).toEqual(['het-gio.html', 'index.html', 'screen.css', 'screen.json']);
    expect(ScreenSchema.parse(JSON.parse(await readFile(join(dir, 'screens/S07/screen.json'), 'utf8')))).toEqual(screen);
    expect(screen).toMatchObject({ code: 'S07', status: 'draft', section: 'theory', device: 'android-medium', waivers: [], states: [{ id: 'het-gio', name: 'Hết giờ', file: 'het-gio.html' }] });

    const html = await readFile(join(dir, 'screens/S07/index.html'), 'utf8');
    expect(html).toContain('<html lang="vi" data-device="android-medium" data-theme="light">');
    expect(html).toContain('<meta name="viewport" content="width=412">');
    expect(html).toContain('<title>S07 · Làm bài thi</title>');
    expect(html).toContain('<main class="frame" data-node="S07" data-role="Frame">');
    expect(html).toContain('data-node="S07.statusBar"');
    expect(html).toContain('<section class="scroll" data-node="S07.body">');
    expect(html).toContain('data-node="S07.gestureBar"');
    for (const href of ['../../system/tokens.css', '../../system/base.css', 'screen.css']) expect(html).toContain(`href="${href}"`);
    // Project mới chưa có components.css thì không link tới file không tồn tại.
    expect(html).not.toContain('components.css');

    const state = await readFile(join(dir, 'screens/S07/het-gio.html'), 'utf8');
    expect(state).toContain('<title>S07@het-gio · Làm bài thi · Hết giờ</title>');
    expect(state).toContain('data-node="S07"');
  });

  it('link components.css khi project có file đó; iOS dùng home indicator', async () => {
    await cp(join(SAMPLE, 'system/components.css'), join(dir, 'system/components.css'));
    await createScreen({ projectDir: dir, code: 'S08', name: 'Kết quả', section: 'theory', device: 'ios-standard' });
    const html = await readFile(join(dir, 'screens/S08/index.html'), 'utf8');
    expect(html).toContain('href="../../system/components.css"');
    expect(html).toContain('data-device="ios-standard"');
    expect(html).toContain('<meta name="viewport" content="width=393">');
    expect(html).toContain('class="c-home-indicator" data-node="S08.homeIndicator"');
  });

  it('mã màn đã có thì SCREEN_EXISTS và không đụng vào file cũ', async () => {
    await createScreen({ projectDir: dir, code: 'S07', name: 'Làm bài thi', section: 'theory' });
    const before = await readFile(join(dir, 'screens/S07/screen.json'), 'utf8');
    await expect(createScreen({ projectDir: dir, code: 'S07', name: 'Khác', section: 'theory' })).rejects.toMatchObject({ code: 'SCREEN_EXISTS' });
    expect(await readFile(join(dir, 'screens/S07/screen.json'), 'utf8')).toBe(before);
    expect((await readdir(join(dir, 'screens'))).sort()).toEqual(['S07']);
  });

  it('section không có trong project.json bị từ chối và không để lại thư mục', async () => {
    await expect(createScreen({ projectDir: dir, code: 'S07', name: 'X', section: 'khong-co' })).rejects.toMatchObject({ code: 'INVALID_NAME' });
    await expect(stat(join(dir, 'screens/S07'))).rejects.toThrow();
  });

  it('mã sai dạng bị từ chối và không để lại thư mục', async () => {
    await expect(createScreen({ projectDir: dir, code: 'screen7', name: 'X', section: 'theory' })).rejects.toThrow();
    await expect(stat(join(dir, 'screens/screen7'))).rejects.toThrow();
  });

  it('không truyền section thì lấy section đầu của project; project không có section thì báo lỗi', async () => {
    expect((await createScreen({ projectDir: dir, code: 'S01', name: 'Đầu tiên' })).section).toBe('theory');
    await createProject({ home, workspace: 'starnest', name: 'Trống', slug: 'trong' });
    await expect(createScreen({ projectDir: projectDir(home, 'starnest', 'trong'), code: 'S01', name: 'X' })).rejects.toMatchObject({ code: 'INVALID_NAME' });
  });
});
