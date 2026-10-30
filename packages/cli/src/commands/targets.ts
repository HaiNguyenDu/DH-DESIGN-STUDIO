import { StudioError } from '@studio/core';
import type { ProjectBackend, Theme } from '../backend/index.js';

export interface TargetOptions {
  frame?: string;
  theme?: string;
}

/** Frame và theme cần chạy: mặc định mọi frame và mọi theme của project. Frame không có là 3, theme không thuộc project là 4. */
export async function resolveTargets(backend: ProjectBackend, options: TargetOptions): Promise<{ ref: string; frames: string[]; themes: Theme[] }> {
  const info = await backend.info();
  if (options.frame !== undefined && !info.frames.includes(options.frame)) {
    throw new StudioError('FRAME_NOT_FOUND', `Không có frame "${options.frame}" trong project ${info.ref}`);
  }
  if (options.theme !== undefined && !(info.themes as string[]).includes(options.theme)) {
    throw new StudioError('INVALID_THEME', `Project không có theme "${options.theme}", chọn trong: ${info.themes.join(', ')}`);
  }
  return {
    ref: info.ref,
    frames: options.frame !== undefined ? [options.frame] : info.frames,
    themes: options.theme !== undefined ? [options.theme as Theme] : info.themes,
  };
}
