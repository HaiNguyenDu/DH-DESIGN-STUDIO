import { DEVICES } from '../util/devices.js';
import type { DeviceId } from '../util/devices.js';

export type NavTransition = 'slide' | 'slide-up' | 'fade' | 'none';
/** Chiều chuyển cảnh: `forward` đi tới, `back` lùi. */
export type NavDirection = 'forward' | 'back';

export const BACK_TARGET = 'back';

const TRANSITIONS: readonly NavTransition[] = ['slide', 'slide-up', 'fade', 'none'];

/** Giá trị `data-nav-transition`; thiếu hoặc lạ thì về `slide`. */
export function parseTransition(raw: string | null | undefined): NavTransition {
  return TRANSITIONS.find((transition) => transition === raw) ?? 'slide';
}

/** `start` của luồng đầu tiên; `flows` thiếu hoặc hỏng thì coi như không có luồng. */
function firstFlowStart(flows: unknown): string | null {
  if (!Array.isArray(flows)) return null;
  const first: unknown = flows[0];
  if (typeof first !== 'object' || first === null) return null;
  const start = (first as { start?: unknown }).start;
  return typeof start === 'string' ? start : null;
}

export interface StartInput {
  /** Frame đang chọn trên canvas. */
  selected: string | null;
  /** Id mọi frame theo thứ tự đọc của canvas. */
  frameIds: readonly string[];
  flows: unknown;
}

/** Màn bắt đầu: frame đang chọn, rồi `start` của luồng đầu nếu frame có thật, rồi frame đầu theo thứ tự đọc. */
export function resolveStart({ selected, frameIds, flows }: StartInput): string | null {
  if (selected !== null && frameIds.includes(selected)) return selected;
  const flowStart = firstFlowStart(flows);
  if (flowStart !== null && frameIds.includes(flowStart)) return flowStart;
  return frameIds[0] ?? null;
}

export interface NavRequest {
  /** `data-nav`: id frame đích hoặc `back`. */
  target: string;
  /** `data-nav-transition` thô. */
  transition?: string | null;
}

export type NavResult =
  | { kind: 'go'; target: string; transition: NavTransition; direction: 'forward' }
  | { kind: 'back'; target: string; transition: NavTransition; direction: 'back' }
  | { kind: 'missing'; target: string }
  | { kind: 'none' };

/** Quyết định một cú bấm `data-nav`: đi tới, lùi, màn đích không có, hoặc không làm gì (lùi khi lịch sử chỉ còn 1 mục). */
export function resolveNav(request: NavRequest, history: readonly string[], frameIds: Iterable<string>): NavResult {
  const transition = parseTransition(request.transition);
  if (request.target === BACK_TARGET) {
    if (history.length < 2) return { kind: 'none' };
    return { kind: 'back', target: history[history.length - 2]!, transition, direction: 'back' };
  }
  const known = frameIds instanceof Set ? frameIds : new Set(frameIds);
  if (!known.has(request.target)) return { kind: 'missing', target: request.target };
  return { kind: 'go', target: request.target, transition, direction: 'forward' };
}

export type HistoryAction = { type: 'push'; target: string } | { type: 'back' } | { type: 'reset'; start: string };

/** Lịch sử màn của phiên; mục cuối là màn đang xem. Không đổi thì trả đúng mảng cũ. */
export function historyReducer(history: readonly string[], action: HistoryAction): readonly string[] {
  switch (action.type) {
    case 'push':
      return [...history, action.target];
    case 'back':
      return history.length < 2 ? history : history.slice(0, -1);
    case 'reset':
      return history.length === 1 && history[0] === action.start ? history : [action.start];
  }
}

/** Vùng thân của chế độ Prototype: cửa sổ trừ thanh trên 48, lề trên 16 và lề dưới 72 (chỗ cho toast). */
export const BODY_INSET = { top: 48 + 16, bottom: 72 } as const;
export const MIN_SCALE = 0.25;
const STEPS_PER_UNIT = 100; // phần trăm nguyên

export interface Size {
  width: number;
  height: number;
}

/** Tỉ lệ khung thiết bị: 1 nếu vừa vùng thân, ngược lại làm tròn xuống phần trăm nguyên, sàn 0,25. */
export function fitScale(viewport: Size, device: DeviceId): number {
  const size: Size = DEVICES.find((option) => option.id === device) ?? DEVICES[0]!;
  const fit = Math.min(viewport.width / size.width, (viewport.height - BODY_INSET.top - BODY_INSET.bottom) / size.height);
  if (fit >= 1) return 1;
  // 1e-9 bù sai số số thực khi fit đúng bằng một phần trăm nguyên.
  return Math.max(MIN_SCALE, Math.floor(fit * STEPS_PER_UNIT + 1e-9) / STEPS_PER_UNIT);
}

export type PrototypeKeyAction = 'close' | 'back' | 'reset';

export interface KeyLike {
  key: string;
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/** Phím của lớp phủ: Esc thoát, ← lùi, R về màn đầu. Kèm phím bổ trợ thì không tính (⌘R là nạp lại trang, ⌥← là lùi của trình duyệt). */
export function prototypeKeyAction(event: KeyLike): PrototypeKeyAction | null {
  if (event.key === 'Escape') return 'close';
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return null;
  if (event.key === 'ArrowLeft') return 'back';
  return event.code === 'KeyR' ? 'reset' : null;
}
