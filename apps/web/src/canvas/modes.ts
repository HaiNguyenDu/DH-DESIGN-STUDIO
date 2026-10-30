import type { RuntimeMode } from '@studio/contract/runtime-messages';
import type { FrameMode } from './lod.js';

/** Chế độ của canvas (docs/02 mục 4): Xem (V), Inspect (I), Góp ý (C). Cùng tên với chế độ của runtime (Prototype là lớp phủ riêng, không phải chế độ của canvas). */
export type CanvasMode = Exclude<RuntimeMode, 'prototype'>;

export const MODE_KEYS: Readonly<Record<CanvasMode, string>> = { view: 'V', inspect: 'I', comment: 'C' };

const CODE_TO_MODE: Readonly<Record<string, CanvasMode>> = { KeyV: 'view', KeyI: 'inspect', KeyC: 'comment' };

/** Phím chuyển chế độ: V, I, C không kèm phím bổ trợ (⌘C là chép, không phải Góp ý). */
export function modeForKey(event: { code: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }): CanvasMode | null {
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return null;
  return CODE_TO_MODE[event.code] ?? null;
}

export type EscapeAction = 'close-popover' | 'clear-node' | 'to-view' | 'clear-frame';

export interface EscapeState {
  mode: CanvasMode;
  /** Có ô soạn hoặc popover đang mở. */
  popover?: boolean;
  /** Có phần tử (`data-node`) đang chọn. */
  node?: boolean;
  /** Có frame đang chọn. */
  frame: boolean;
}

/** Esc (AC11): đóng ô soạn hoặc popover, rồi bỏ chọn phần tử, rồi về chế độ Xem, rồi bỏ chọn frame. */
export function escapeAction(state: EscapeState): EscapeAction | null {
  if (state.popover) return 'close-popover';
  if (state.node) return 'clear-node';
  if (state.mode !== 'view') return 'to-view';
  return state.frame ? 'clear-frame' : null;
}

/** Ở Inspect và Góp ý, bấm vào frame đang hiện ảnh thì camera bay vừa frame để frame thành iframe. */
export const shouldFlyToFrame = (mode: CanvasMode, frameMode: FrameMode | undefined): boolean => mode !== 'view' && frameMode === 'image';
