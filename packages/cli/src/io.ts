import type { FrameRenderer } from '@studio/renderer';
import { resolveStudioHome } from '@studio/core';
import type { DoctorOptions } from './doctor.js';

export interface CliIo {
  env: NodeJS.ProcessEnv;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  /** Renderer cho chế độ cục bộ (server tắt). Mặc định là pool Playwright Chromium; test đưa renderer giả vào. */
  createRenderer?: () => FrameRenderer;
  /** Cho `studio doctor`: test giả lập phiên bản Node, cổng và Chromium hỏng. Mặc định đo môi trường thật. */
  doctor?: DoctorOptions;
}

export const processIo: CliIo = {
  env: process.env,
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
};

/** Những gì mỗi lệnh cần: io, thư mục gốc `$STUDIO_HOME` và hàm in JSON thành công ra stdout. */
export interface CommandContext {
  io: CliIo;
  home: string;
  print: (value: unknown) => void;
}

export const createContext = (io: CliIo): CommandContext => ({
  io,
  home: resolveStudioHome(io.env),
  print: (value) => io.stdout(`${JSON.stringify(value, null, 2)}\n`),
});
