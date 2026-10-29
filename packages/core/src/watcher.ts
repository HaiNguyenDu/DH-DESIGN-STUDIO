import { watch, type FSWatcher, type Stats } from 'node:fs';
import { readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import chokidar from 'chokidar';
import { isTempPath, tempName } from './atomic-write.js';

export type WatchEvent = 'add' | 'addDir' | 'change' | 'unlink' | 'unlinkDir';

export interface StudioWatcher {
  close(): Promise<void>;
}

/** Bỏ file tạm của core, file ẩn, file sao lưu của editor, `.studio/`, `.git/` và `exports/` ở gốc project (docs/04 mục 5.1). */
export function isIgnored(root: string, path: string): boolean {
  if (isTempPath(path)) return true;
  const segments = relative(root, path).split(sep);
  if (segments[0] === '') return false;
  // segments: [workspace, 'projects', project, <thư mục đầu trong project>, ...]
  if (segments[3] === 'exports') return true;
  return segments.some((segment) => segment.startsWith('.') || segment.endsWith('~'));
}

/** Nền tảng mà `fs.watch(root, { recursive: true })` dùng dịch vụ của hệ điều hành cho cả cây (FSEvents, ReadDirectoryChangesW). */
const NATIVE_RECURSIVE = process.platform === 'darwin' || process.platform === 'win32';

/** Thư mục mới được quét đối chiếu sau chừng này ms không có thư mục mới nào nữa. */
const RESCAN_MS = 300;

/** Chờ luồng FSEvents nhận được file thăm dò tối đa chừng này ms. */
const LIVE_TIMEOUT_MS = 5000;

/** Theo dõi `root` và quét lại toàn bộ khi khởi động (`ignoreInitial: false`). Trả về khi chokidar báo `ready`. */
export async function startWatcher(root: string, onEvent: (event: WatchEvent, path: string) => void): Promise<StudioWatcher> {
  // chokidar gắn fs.watch vào từng thư mục. Trên macOS các bộ theo dõi thư mục này dùng chung một luồng FSEvents, luồng được
  // dựng lại mỗi khi gắn thêm thư mục, và sự kiện xảy ra trong lúc dựng lại bị mất: chép cả cây vào (`cp -r` một project)
  // thì chokidar có thể không thấy cả thư mục con lẫn file trong đó, nhất là khi máy bận. Luồng cũng chỉ chạy thật sau khi
  // khởi động một lúc, nên startWatcher chỉ trả về khi luồng đã nhận được sự kiện của một file thăm dò. Hai lớp bù:
  // - quét đối chiếu: mỗi thư mục mới được quét lại khi cây đã ổn định, file chưa từng báo được phát `add`, file có
  //   (mtime, kích thước) khác lần báo trước được phát `change`;
  // - trên macOS và Windows, `fs.watch(root, { recursive: true })` theo dõi cả cây mà không cần gắn từng thư mục, nên thay
  //   đổi về sau trong cây mới chép vẫn được thấy.
  // Mọi sự kiện file đi qua cùng một phép đối chiếu dấu nên một lần ghi không bị báo trùng từ hai nguồn.
  const watcher = chokidar.watch(root, {
    ignored: (path) => isIgnored(root, path),
    ignoreInitial: false,
    persistent: true,
    alwaysStat: true,
  });
  const signatures = new Map<string, string>();
  const emitFile = (event: 'add' | 'change', path: string, stats: Stats | undefined) => {
    const signature = stats ? `${stats.mtimeMs}:${stats.size}` : '';
    if (signature !== '' && signatures.get(path) === signature) return;
    signatures.set(path, signature);
    onEvent(event, path);
  };

  let ready = false;
  let closed = false;
  let native: FSWatcher | undefined;
  const fresh = new Set<string>();
  let rescan: ReturnType<typeof setTimeout> | undefined;
  const queueScan = (dir: string) => {
    fresh.add(dir);
    clearTimeout(rescan);
    rescan = setTimeout(() => {
      const dirs = [...fresh];
      fresh.clear();
      for (const dir of dirs) void scan(dir);
    }, RESCAN_MS);
  };
  const scan = async (dir: string): Promise<void> => {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (closed || isIgnored(root, path)) continue;
      if (entry.isDirectory()) await scan(path);
      else if (entry.isFile()) await check(path);
    }
  };
  // Đường dẫn đang được stat; true nghĩa là có sự kiện mới trong lúc stat nên phải stat lại.
  const recheck = new Map<string, boolean>();
  const check = async (path: string) => {
    if (recheck.has(path)) {
      recheck.set(path, true);
      return;
    }
    try {
      do {
        recheck.set(path, false);
        const stats = await stat(path).catch((error: NodeJS.ErrnoException) => error.code ?? 'UNKNOWN');
        if (closed) return;
        if (typeof stats !== 'string') {
          if (stats.isFile()) emitFile(signatures.has(path) ? 'change' : 'add', path, stats);
          else if (stats.isDirectory()) queueScan(path);
        } else if ((stats === 'ENOENT' || stats === 'ENOTDIR') && signatures.delete(path)) {
          onEvent('unlink', path);
        }
      } while (recheck.get(path));
    } finally {
      recheck.delete(path);
    }
  };

  watcher.on('all', (event, path, stats) => {
    if (event === 'add' || event === 'change') {
      emitFile(event, path, stats);
    } else if (event === 'unlink') {
      if (signatures.delete(path) || !native) onEvent(event, path);
    } else if (event === 'addDir') {
      if (ready) queueScan(path);
      onEvent(event, path);
    } else if (event === 'unlinkDir') {
      for (const file of signatures.keys()) if (file.startsWith(path + sep)) signatures.delete(file);
      onEvent(event, path);
    }
  });
  await new Promise<void>((resolve, reject) => {
    watcher.once('ready', () => resolve());
    watcher.once('error', (error) => reject(error));
  });
  ready = true;
  watcher.on('error', () => undefined);
  if (NATIVE_RECURSIVE) {
    const probe = tempName(join(root, 'watch-probe'));
    let live: (() => void) | undefined;
    native = watch(root, { recursive: true, persistent: true }, (_type, filename) => {
      if (closed || !filename) return;
      if (filename === probe) return live?.();
      const path = join(root, filename);
      if (!isIgnored(root, path)) void check(path);
    });
    native.on('error', () => undefined);
    await waitLive(join(root, probe), (resolve) => (live = resolve));
  }
  return {
    close: () => {
      closed = true;
      clearTimeout(rescan);
      native?.close();
      return watcher.close();
    },
  };
}

/** Ghi lại file thăm dò cho tới khi watcher báo đã thấy nó (hoặc hết LIVE_TIMEOUT_MS), rồi xoá file. */
async function waitLive(probe: string, onLive: (resolve: () => void) => void): Promise<void> {
  const seen = new Promise<true>((resolve) => onLive(() => resolve(true)));
  const deadline = Date.now() + LIVE_TIMEOUT_MS;
  try {
    for (let attempt = 0; Date.now() < deadline; attempt += 1) {
      await writeFile(probe, String(attempt));
      if (await Promise.race([seen, new Promise<false>((resolve) => setTimeout(() => resolve(false), 50))])) return;
    }
  } catch {
    // Không ghi được vào thư mục gốc: vẫn theo dõi như thường, chỉ không chờ được luồng sẵn sàng.
  } finally {
    await rm(probe, { force: true });
  }
}
