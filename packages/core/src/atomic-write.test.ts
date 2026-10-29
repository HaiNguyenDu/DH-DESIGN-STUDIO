import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Giả lập lỗi giữa lúc ghi file tạm và lúc rename. Mặc định gọi hàm thật.
const faults = vi.hoisted(() => ({ rename: undefined as Error | undefined, writeAfterHalf: undefined as Error | undefined }));
vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...real,
    rename: async (...args: Parameters<typeof real.rename>) => {
      if (faults.rename) throw faults.rename;
      return real.rename(...args);
    },
    open: async (...args: Parameters<typeof real.open>) => {
      const handle = await real.open(...args);
      const fault = faults.writeAfterHalf;
      if (!fault || args[1] !== 'wx') return handle;
      return new Proxy(handle, {
        get(target, prop) {
          if (prop === 'writeFile') {
            return async (data: string) => {
              await target.writeFile(data.slice(0, Math.floor(data.length / 2)));
              throw fault;
            };
          }
          const value = Reflect.get(target, prop) as unknown;
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
    },
  };
});

const { TEMP_SUFFIX, isTempPath, writeFileAtomic, writeJsonAtomic } = await import('./atomic-write.js');

let dir: string;
let target: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'studio-atomic-'));
  target = join(dir, 'data.json');
  faults.rename = undefined;
  faults.writeAfterHalf = undefined;
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const parsed = async () => JSON.parse(await readFile(target, 'utf8'));
const names = () => readdir(dir);

describe('AC12: ghi nguyên tử', () => {
  it('ghi nội dung mới đầy đủ và không để file tạm', async () => {
    await writeJsonAtomic(target, { v: 1, tên: 'Học lái' });
    expect(await parsed()).toEqual({ v: 1, tên: 'Học lái' });
    expect(await names()).toEqual(['data.json']);
  });

  it('ghi đè file cũ bằng nội dung mới', async () => {
    await writeJsonAtomic(target, { v: 1 });
    await writeJsonAtomic(target, { v: 2 });
    expect(await parsed()).toEqual({ v: 2 });
  });

  it('tên file tạm có đuôi nhận diện và isTempPath nhận ra nó', async () => {
    const { tempName } = await import('./atomic-write.js');
    const name = tempName(target);
    expect(name.endsWith(TEMP_SUFFIX)).toBe(true);
    expect(isTempPath(join(dir, name))).toBe(true);
    expect(isTempPath(target)).toBe(false);
  });

  it('lỗi giữa file tạm và rename: ném lỗi, đích vẫn là nội dung cũ parse được, không sót file tạm', async () => {
    await writeJsonAtomic(target, { v: 'cũ' });
    faults.rename = new Error('rename hỏng');
    await expect(writeJsonAtomic(target, { v: 'mới' })).rejects.toThrow('rename hỏng');
    expect(await parsed()).toEqual({ v: 'cũ' });
    expect(await names()).toEqual(['data.json']);
  });

  it('lỗi khi ghi dở file tạm: đích vẫn là nội dung cũ nguyên vẹn', async () => {
    await writeJsonAtomic(target, { v: 'cũ', phần: 'x'.repeat(1000) });
    const before = await readFile(target, 'utf8');
    faults.writeAfterHalf = new Error('đĩa đầy');
    await expect(writeJsonAtomic(target, { v: 'mới', phần: 'y'.repeat(1000) })).rejects.toThrow('đĩa đầy');
    expect(await readFile(target, 'utf8')).toBe(before);
    expect(await parsed()).toMatchObject({ v: 'cũ' });
    expect(await names()).toEqual(['data.json']);
  });

  it('lỗi ngay lần ghi đầu tiên (chưa có đích): đích không tồn tại, không sót file tạm', async () => {
    faults.rename = new Error('rename hỏng');
    await expect(writeFileAtomic(target, '{}')).rejects.toThrow();
    expect(await names()).toEqual([]);
  });

  it('ghi xong sau lỗi: lần ghi tiếp theo thành công', async () => {
    faults.rename = new Error('rename hỏng');
    await expect(writeJsonAtomic(target, { v: 1 })).rejects.toThrow();
    faults.rename = undefined;
    await writeJsonAtomic(target, { v: 2 });
    expect(await parsed()).toEqual({ v: 2 });
  });

  it('isTempPath nhận ra file tạm sót lại để index và watcher bỏ qua', async () => {
    await writeJsonAtomic(target, { v: 1 });
    await writeFile(join(dir, `.data.json.123.abcd${TEMP_SUFFIX}`), '{"v":'); // JSON dở dang
    const indexed = (await names()).filter((name) => !isTempPath(join(dir, name)));
    expect(indexed).toEqual(['data.json']);
    expect(isTempPath(join(dir, `.staging${TEMP_SUFFIX}`, 'workspace.json'))).toBe(true);
  });
});
