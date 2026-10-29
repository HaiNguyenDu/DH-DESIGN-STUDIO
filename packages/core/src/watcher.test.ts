import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { startWatcher } from './watcher.js';

const SAMPLE = resolve(import.meta.dirname, '../../../fixtures/sample-project');
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

describe('startWatcher', () => {
  // chokidar (fs.watch) bỏ sót thay đổi trong thư mục vừa được `cp -r` vào sau khi watcher chạy, khoảng 40% số lần
  // nếu không gắn lại thư mục mới. Lặp nhiều vòng để lỗi này không lọt qua một cách ngẫu nhiên.
  it('vẫn thấy sửa file trong project vừa được chép vào khi watcher đang chạy (lặp 8 vòng)', async () => {
    for (let round = 0; round < 8; round += 1) {
      const root = await mkdtemp(join(tmpdir(), 'studio-watch-'));
      const workspaces = join(root, 'workspaces');
      await mkdir(join(workspaces, 'starnest/projects'), { recursive: true });
      const changed: string[] = [];
      const watcher = await startWatcher(workspaces, (event, path) => {
        if (event === 'change') changed.push(path);
      });
      try {
        const dir = join(workspaces, 'starnest/projects/p');
        await cp(SAMPLE, dir, { recursive: true });
        await sleep(1200 + (round % 3) * 800);
        const file = join(dir, 'screens/S07/index.html');
        await writeFile(file, `${await readFile(file, 'utf8')}<!-- vòng ${round} -->`);
        const deadline = Date.now() + 3000;
        while (!changed.some((path) => path === file) && Date.now() < deadline) await sleep(25);
        expect(changed, `vòng ${round}: không thấy sự kiện change của ${file}`).toContain(file);
      } finally {
        await watcher.close();
        await rm(root, { recursive: true, force: true });
      }
    }
  }, 90_000);
});
