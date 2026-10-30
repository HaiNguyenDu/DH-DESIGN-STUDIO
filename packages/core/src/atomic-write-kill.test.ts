import { spawn } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isTempPath } from './atomic-write.js';

const atomicDist = pathToFileURL(resolve(import.meta.dirname, '../dist/atomic-write.js')).href;

// Tiến trình con thay `rename` bằng bản treo vô hạn: file tạm đã ghi đủ và fsync, rename chưa xảy ra.
const CHILD = `
import fsp from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
const [, , atomicUrl, target] = process.argv;
fsp.rename = async () => { console.log('READY'); await new Promise(() => {}); };
syncBuiltinESMExports();
const { writeJsonAtomic } = await import(atomicUrl);
await writeJsonAtomic(target, { v: 'mới', padding: 'y'.repeat(100000) });
`;

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'studio-kill-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function killDuringWrite(target: string) {
  const script = join(dir, 'child.mjs');
  await writeFile(script, CHILD);
  const child = spawn(process.execPath, [script, atomicDist, target], { cwd: dir, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise<void>((done, fail) => {
    child.on('error', fail);
    child.on('exit', () => fail(new Error('tiến trình con thoát trước khi tới rename')));
    child.stdout.on('data', (chunk: Buffer) => chunk.toString().includes('READY') && done());
  });
  const exited = new Promise((done) => child.on('exit', (code, signal) => done(signal ?? code)));
  child.kill('SIGKILL');
  expect(await exited).toBe('SIGKILL');
}

describe('AC12: kill tiến trình con giữa file tạm và rename', () => {
  it('đích đã có: vẫn là nội dung cũ nguyên vẹn, file tạm sót lại bị index bỏ qua', async () => {
    const target = join(dir, 'data.json');
    await writeFile(target, `${JSON.stringify({ v: 'cũ' })}\n`);
    await killDuringWrite(target);

    expect(JSON.parse(await readFile(target, 'utf8'))).toEqual({ v: 'cũ' });
    const all = await readdir(dir);
    const leftovers = all.filter((name) => isTempPath(join(dir, name)));
    expect(leftovers).toHaveLength(1);
    // Index chỉ đọc các file không phải file tạm.
    const indexed = all.filter((name) => name.endsWith('.json') && !isTempPath(join(dir, name)));
    expect(indexed).toEqual(['data.json']);
  }, 20_000);

  it('chưa có đích: đích không tồn tại, không ai đọc nhầm file tạm', async () => {
    const target = join(dir, 'data.json');
    await killDuringWrite(target);
    const indexed = (await readdir(dir)).filter((name) => name.endsWith('.json') && !isTempPath(join(dir, name)));
    expect(indexed).toEqual([]);
  }, 20_000);
});
