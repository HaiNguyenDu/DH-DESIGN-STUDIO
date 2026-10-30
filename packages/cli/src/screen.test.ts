import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ScreenSchema } from '@studio/contract';
import { REF, WS, cleanup, forbiddenRenderer, makeHome, studio } from '../test/helpers.js';

let home: string;
let dir: string;
beforeEach(async () => {
  ({ home, projectDir: dir } = await makeHome());
});
afterEach(() => cleanup(home));

const create = (...argv: string[]) => studio(home, ['screen', 'create', REF, ...argv], forbiddenRenderer);
const exists = (rel: string) => stat(join(dir, rel)).then(() => true, () => false);
const text = (rel: string) => readFile(join(dir, rel), 'utf8');

describe('AC27: studio screen create, server tắt', () => {
  it('sinh screen.json draft, index.html, <state>.html, screen.css theo khung docs/03 mục 6.1: mã 0', async () => {
    const result = await create('S20', '--name', 'Làm bài thi', '--section', 'theory', '--state', 'het-gio:Hết giờ', '--state', 'dang-tai:Đang tải', '--json');
    expect(result.code, result.stderr).toBe(0);
    expect(result.stderr).toBe('');
    expect((await readdir(join(dir, 'screens/S20'))).sort()).toEqual(['dang-tai.html', 'het-gio.html', 'index.html', 'screen.css', 'screen.json']);

    const screen = ScreenSchema.parse(JSON.parse(await text('screens/S20/screen.json')));
    expect(screen).toMatchObject({
      code: 'S20',
      name: 'Làm bài thi',
      section: 'theory',
      device: 'android-medium',
      status: 'draft',
      waivers: [],
      states: [
        { id: 'het-gio', name: 'Hết giờ', file: 'het-gio.html' },
        { id: 'dang-tai', name: 'Đang tải', file: 'dang-tai.html' },
      ],
    });
    expect(result.out).toEqual({
      project: REF,
      screen,
      files: ['screens/S20/index.html', 'screens/S20/het-gio.html', 'screens/S20/dang-tai.html', 'screens/S20/screen.css', 'screens/S20/screen.json'],
    });

    const index = await text('screens/S20/index.html');
    expect(index).toContain('<main class="frame" data-node="S20" data-role="Frame">');
    expect(index).toContain('href="screen.css"');
    expect(await text('screens/S20/het-gio.html')).toContain('<title>S20@het-gio · Làm bài thi · Hết giờ</title>');
  });

  it('--device đổi thiết bị của màn và khung HTML; tên state giữ dấu hai chấm sau dấu đầu', async () => {
    const result = await create('S21', '--name', 'Kết quả', '--section', 'theory', '--device', 'ios-standard', '--state', 'loi:Lỗi: mất mạng');
    expect(result.code, result.stderr).toBe(0);
    expect(result.out.screen).toMatchObject({ device: 'ios-standard', states: [{ id: 'loi', name: 'Lỗi: mất mạng' }] });
    expect(await text('screens/S21/index.html')).toContain('data-device="ios-standard"');
  });

  it('mã 1: thiếu --name, --section, mã màn hay tham chiếu; --state thiếu giá trị', async () => {
    const cases = [
      ['screen', 'create', REF, 'S20', '--section', 'theory'],
      ['screen', 'create', REF, 'S20', '--name', 'X'],
      ['screen', 'create', REF, '--name', 'X', '--section', 'theory'],
      ['screen', 'create', '--name', 'X', '--section', 'theory'],
      ['screen', 'create', REF, 'S20', '--name', 'X', '--section', 'theory', '--state'],
    ];
    for (const argv of cases) {
      const result = await studio(home, argv, forbiddenRenderer);
      expect(result.code, argv.join(' ')).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.err.error.code).toBe('USAGE');
    }
    expect(await exists('screens/S20')).toBe(false);
  });

  it('mã 3: workspace hoặc project không có', async () => {
    const workspace = await studio(home, ['screen', 'create', 'khong-co/hoc-lai-o-to', 'S20', '--name', 'X', '--section', 'theory'], forbiddenRenderer);
    expect([workspace.code, workspace.err.error.code]).toEqual([3, 'WORKSPACE_NOT_FOUND']);
    const project = await studio(home, ['screen', 'create', `${WS}/khong-co`, 'S20', '--name', 'X', '--section', 'theory'], forbiddenRenderer);
    expect([project.code, project.err.error.code]).toEqual([3, 'PROJECT_NOT_FOUND']);
  });

  it('mã 4: section không có trong project.json, không để lại thư mục', async () => {
    const result = await create('S20', '--name', 'X', '--section', 'khong-co');
    expect(result.code).toBe(4);
    expect(result.stdout).toBe('');
    expect(result.err.error.message).toContain('khong-co');
    expect(await exists('screens/S20')).toBe(false);
  });

  it('mã 4: --state sai dạng (không có ":", id hoặc tên rỗng, id sai slug, id trùng), không để lại thư mục', async () => {
    const specs = [['het-gio'], [':Hết giờ'], ['het-gio:'], ['het-gio:   '], ['Het Gio:Hết giờ'], ['het-gio:Một', 'het-gio:Hai']];
    for (const states of specs) {
      const result = await create('S20', '--name', 'X', '--section', 'theory', ...states.flatMap((state) => ['--state', state]));
      expect(result.code, states.join(' | ')).toBe(4);
      expect(result.err.error.code).toBe('INVALID_DATA');
    }
    expect(await exists('screens/S20')).toBe(false);
  });

  it('mã 4: mã màn sai dạng, thiết bị lạ, tên chỉ có khoảng trắng', async () => {
    for (const argv of [['screen7', '--name', 'X'], ['S20', '--name', 'X', '--device', 'galaxy'], ['S20', '--name', '   ']]) {
      const result = await create(...argv, '--section', 'theory');
      expect(result.code, argv.join(' ')).toBe(4);
      expect(result.err.error.code).toBe('INVALID_DATA');
    }
    expect(await exists('screens/screen7')).toBe(false);
    expect(await exists('screens/S20')).toBe(false);
  });

  it('mã 4 SCREEN_EXISTS: màn đã có thì không ghi đè bất kỳ file nào', async () => {
    const files = ['screens/S07/index.html', 'screens/S07/screen.json', 'screens/S07/het-gio.html'];
    const before = await Promise.all(files.map(text));
    const result = await create('S07', '--name', 'Tên khác', '--section', 'theory', '--state', 'khac:Khác');
    expect(result.code).toBe(4);
    expect(result.stdout).toBe('');
    expect(result.err.error.code).toBe('SCREEN_EXISTS');
    expect(await Promise.all(files.map(text))).toEqual(before);
    expect(await exists('screens/S07/khac.html')).toBe(false);
  });
});

describe('AC27: màn mới sạch C-CONTRACT-* (Chromium thật)', () => {
  it('check --frame S20 và S20@het-gio ra 0 finding C-CONTRACT-*', async () => {
    expect((await create('S20', '--name', 'Làm bài thi', '--section', 'theory', '--state', 'het-gio:Hết giờ')).code).toBe(0);
    for (const frame of ['S20', 'S20@het-gio']) {
      // Chạy với renderer mặc định (Chromium thật). Màn trống có thể còn lỗi luật khác, nên mã thoát không xét ở đây.
      const result = await studio(home, ['check', REF, '--frame', frame]);
      expect(result.out, `${frame}: ${result.stderr}`).toBeDefined();
      expect(result.out.errors, frame).toBeUndefined();
      const contract = result.out.findings.filter((finding: { rule: string }) => finding.rule.startsWith('C-CONTRACT-'));
      expect(contract, `${frame}: ${JSON.stringify(contract)}`).toEqual([]);
      expect(result.out.findings.every((finding: { frame: string }) => finding.frame === frame)).toBe(true);
    }
  }, 60_000);

  it('đối chứng: thêm media query vào screen.css thì C-CONTRACT-05 báo ngay (bộ kiểm thật sự chạy)', async () => {
    expect((await create('S20', '--name', 'Làm bài thi', '--section', 'theory')).code).toBe(0);
    await writeFile(join(dir, 'screens/S20/screen.css'), '@media (min-width: 600px) { .scroll { padding: 0; } }\n');
    const result = await studio(home, ['check', REF, '--frame', 'S20', '--theme', 'light']);
    expect(result.out.findings.map((finding: { rule: string }) => finding.rule)).toContain('C-CONTRACT-05');
  }, 60_000);
});
