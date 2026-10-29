import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { tempName } from './atomic-write.js';
import type { StudioError } from './errors.js';

const exists = (path: string) =>
  stat(path).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return false;
      throw error;
    },
  );

/**
 * Dựng thư mục trong thư mục tạm (tên nhận diện được, watcher bỏ qua) rồi đổi tên vào chỗ đích,
 * để người quan sát không bao giờ thấy thư mục dở. Đích đã có thì báo `conflict` và không đụng vào.
 */
export async function createDirectoryStaged(target: string, build: (staging: string) => Promise<void>, conflict: () => StudioError): Promise<void> {
  const parent = dirname(target);
  await mkdir(parent, { recursive: true });
  if (await exists(target)) throw conflict();

  const staging = join(parent, tempName(basename(target)));
  try {
    await mkdir(staging);
    await build(staging);
    await rename(staging, target);
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOTEMPTY' || code === 'EEXIST') throw conflict();
    throw error;
  }
}
