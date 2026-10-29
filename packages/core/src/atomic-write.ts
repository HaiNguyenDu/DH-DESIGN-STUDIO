import { randomBytes } from 'node:crypto';
import { open, rename, rm } from 'node:fs/promises';
import { basename, dirname, join, sep } from 'node:path';

/** Đuôi của mọi file và thư mục tạm do core tạo. Watcher và index bỏ qua tên có đuôi này. */
export const TEMP_SUFFIX = '.studio-tmp';

export const tempName = (target: string) => `.${basename(target)}.${process.pid}.${randomBytes(4).toString('hex')}${TEMP_SUFFIX}`;

/** Đúng khi một đoạn nào trong đường dẫn là file hay thư mục tạm của core. */
export const isTempPath = (path: string) => path.split(sep).some((segment) => segment.endsWith(TEMP_SUFFIX));

/** Ghi file tạm cùng thư mục, fsync, rồi rename. Đích luôn là nội dung cũ nguyên vẹn hoặc nội dung mới đầy đủ. */
export async function writeFileAtomic(file: string, content: string | Uint8Array): Promise<void> {
  const dir = dirname(file);
  const temp = join(dir, tempName(file));
  try {
    const handle = await open(temp, 'wx');
    try {
      await handle.writeFile(content);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temp, file);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
  await syncDirectory(dir);
}

/** Mọi lần ghi JSON của Studio và CLI đi qua hàm này. */
export const writeJsonAtomic = (file: string, data: unknown) => writeFileAtomic(file, `${JSON.stringify(data, null, 2)}\n`);

/** Bền hoá tên file mới trong thư mục. Hệ thống không mở được thư mục thì bỏ qua. */
async function syncDirectory(dir: string) {
  try {
    const handle = await open(dir, 'r');
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  } catch {
    // Không phải nền tảng nào cũng cho fsync thư mục.
  }
}
