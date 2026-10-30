import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FrameRenderer } from '@studio/renderer';
import { run, type CliIo } from '../src/run.js';

export { FRAME_COUNT, PROJECT, REF, WS, FakeRenderer, boot, cleanup, http, makeHome, stopAll } from '../../../apps/server/test/harness.js';

export interface Result {
  code: number;
  stdout: string;
  stderr: string;
  /** `stdout` đã parse; chỉ dùng khi lệnh in JSON thành công. */
  out: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  /** `stderr` đã parse. */
  err: any; // eslint-disable-line @typescript-eslint/no-explicit-any
}

const parse = (text: string) => (text.trim() ? JSON.parse(text) : undefined);

export interface StudioExtras {
  /** Biến môi trường thêm vào ngoài STUDIO_HOME, ví dụ `STUDIO_AGENT_NAME`. */
  env?: Record<string, string>;
  doctor?: CliIo['doctor'];
}

/** Chạy `studio` trong tiến trình test với STUDIO_HOME của test và renderer (giả hoặc mặc định). */
export async function studio(home: string, argv: string[], createRenderer?: () => FrameRenderer, extras: StudioExtras = {}): Promise<Result> {
  let stdout = '';
  let stderr = '';
  const code = await run(argv, {
    env: { STUDIO_HOME: home, ...extras.env },
    stdout: (text) => (stdout += text),
    stderr: (text) => (stderr += text),
    ...(createRenderer && { createRenderer }),
    ...(extras.doctor && { doctor: extras.doctor }),
  });
  return { code, stdout, stderr, out: parse(stdout), err: parse(stderr) };
}

/** Renderer thay cho Chromium khi test khẳng định CLI không được tự mở renderer. */
export const forbiddenRenderer = (): FrameRenderer => {
  throw new Error('CLI mở renderer cục bộ trong khi server đang chạy');
};

export const readText = (dir: string, rel: string) => readFile(join(dir, rel), 'utf8');
