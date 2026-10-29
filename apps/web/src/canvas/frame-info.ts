import type { CanvasFrame } from '@studio/contract';

export interface FrameInfo extends CanvasFrame {
  /** Mã hiển thị: `S07` cho màn, `S07.1` cho trạng thái thứ nhất của S07, tên slug cho frame design system. */
  code: string;
  /** Tên hiển thị không kèm mã (trạng thái bỏ phần tên màn gốc). */
  title: string;
  /** Mã màn gốc của frame trạng thái. */
  parent?: string;
}

const STATE_SEPARATOR = ' · ';

/** Thêm mã và tên hiển thị cho từng frame, giữ nguyên thứ tự của server (thứ tự đọc). */
export function describeFrames(frames: readonly CanvasFrame[]): FrameInfo[] {
  const stateCount = new Map<string, number>();
  return frames.map((frame) => {
    if (frame.kind === 'state') {
      const parent = frame.id.split('@')[0] as string;
      const index = (stateCount.get(parent) ?? 0) + 1;
      stateCount.set(parent, index);
      const cut = frame.name.indexOf(STATE_SEPARATOR);
      return { ...frame, code: `${parent}.${index}`, title: cut === -1 ? frame.name : frame.name.slice(cut + STATE_SEPARATOR.length), parent };
    }
    if (frame.kind === 'system') return { ...frame, code: frame.id.replace(/^DS-/, ''), title: frame.name };
    return { ...frame, code: frame.id, title: frame.name };
  });
}

/** Nhãn đầy đủ trên canvas: `S07 · Làm bài thi`; frame trạng thái chỉ có tên. */
export const fullLabel = (frame: FrameInfo): string => (frame.kind === 'screen' ? `${frame.code} · ${frame.title}` : frame.title);
