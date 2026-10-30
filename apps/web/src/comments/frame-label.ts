import { vi } from '../i18n/vi.js';
import type { FrameInfo } from '../canvas/frame-info.js';

/** Mã màn của frame: frame trạng thái mang mã của màn gốc (`S07`), không phải mã thứ tự (`S07.1`). */
export const frameCode = (frame: Pick<FrameInfo, 'code' | 'parent'>): string => frame.parent ?? frame.code;

/** `S07 · Làm bài thi`: mã màn và tên frame. */
export const frameWhere = (frame: Pick<FrameInfo, 'code' | 'parent' | 'title'>): string => vi.comments.where(frameCode(frame), frame.title);
