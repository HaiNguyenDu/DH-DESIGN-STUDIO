/**
 * Giao thức postMessage giữa app (cha) và frame-runtime (trong iframe), docs/04 mục 3.4 và 4.
 * Không import zod: runtime bundle qua subpath `@studio/contract/runtime-messages` không kéo zod vào.
 * Toạ độ và hộp ở hệ toạ độ viewport của frame; app tự đổi sang toạ độ màn hình theo vị trí và zoom của iframe.
 */
import type { Anchor, AnchorRect } from './anchor.js';

export const RUNTIME_PROTOCOL_VERSION = 1 as const;

export const RUNTIME_SOURCE = 'studio-runtime' as const;
export const APP_SOURCE = 'studio-app' as const;

export type RuntimeMode = 'view' | 'inspect' | 'comment' | 'prototype';
export type RuntimeTheme = 'light' | 'dark';

export interface KeyModifiers {
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

/** Style tính sẵn của một node (giá trị `getComputedStyle`) kèm tên biến CSS tra ngược theo theme. */
export interface NodeStyle {
  /** Thuộc tính CSS → giá trị tính được. */
  values: Record<string, string>;
  /** Thuộc tính CSS → tên biến token (ví dụ `--color-primary`); thiếu nghĩa là giá trị không phải token. */
  tokens: Record<string, string>;
}

export interface NodeBox {
  node: string;
  rect: AnchorRect;
}

export interface NodeInfo extends NodeBox {
  tag: string;
  /** Chữ của node, đã gộp khoảng trắng và cắt ≤ 200 ký tự (cùng quy tắc với bản đồ node của renderer). */
  text: string;
  style: NodeStyle;
  /** `data-role` và `data-nav` của node (mục "Hợp đồng" của panel Inspect); thiếu nghĩa là node không khai báo. */
  role?: string;
  nav?: string;
}

/** Vùng bấm được (`[data-nav]`) trong frame ở chế độ Prototype; `rect` ở toạ độ viewport của frame. */
export interface Hotspot {
  rect: AnchorRect;
  /** Bo góc của vùng (px), để app vẽ viền loé đúng hình. */
  radius: number;
  /** Giá trị `data-nav`: mã frame đích hoặc `back`. */
  target: string;
  /** `data-nav-transition` của vùng; thiếu hoặc lạ thì `slide`. */
  transition: NavTransition;
  /** `data-node` gần nhất của vùng; rỗng nếu không có. */
  node: string;
  /** Nhãn của vùng: `aria-label`, không có thì chữ của vùng, không có nữa thì `node`. */
  label: string;
}

/** Cách chuyển cảnh khai báo ở `data-nav-transition`. */
export type NavTransition = 'slide' | 'slide-up' | 'fade' | 'none';

/** Một anchor cần giải; `id` là id comment để ghép kết quả. */
export interface AnchorQuery {
  id: string;
  node: Anchor['node'];
  textQuote?: Anchor['textQuote'];
}

/** Kết quả tra cho một anchor: hộp của node và hộp theo chữ (`null` là không thấy). App ghép vào `resolveAnchor`. */
export interface AnchorLookupResult {
  id: string;
  byNode: AnchorRect | null;
  byText: AnchorRect | null;
}

/** Tin runtime → app: tên tin → phần dữ liệu riêng của tin đó. */
export interface RuntimeMessageMap {
  ready: Record<never, never>;
  error: { message: string };
  /** `null` là con trỏ ra khỏi mọi node. */
  hover: { target: NodeBox | null };
  select: { target: NodeInfo | null };
  /** Trả lời `inspect-node` và `select-relative`. */
  inspect: { target: NodeInfo | null };
  /** Bấm ở chế độ Góp ý: node gần nhất có `data-node` và điểm bấm. */
  'anchor-hit': { point: { x: number; y: number }; target: (NodeBox & { text: string }) | null };
  'anchors-resolved': { results: AnchorLookupResult[] };
  /** Chế độ Prototype: bấm vào `[data-nav]`; `node` là `data-node` gần nhất của phần tử đó (rỗng nếu không có). */
  nav: { target: string; node: string; transition: NavTransition };
  /** Chế độ Prototype: bấm vào vùng chết (runtime tự loé viền các vùng `[data-nav]`), kèm mọi vùng bấm được. */
  'dead-click': { point: { x: number; y: number }; hotspots: Hotspot[] };
  /** Chế độ Prototype: danh sách vùng bấm được, gửi khi ready, đổi sang Prototype, vùng `.scroll` cuộn và resize. */
  hotspots: { hotspots: Hotspot[] };
  wheel: { deltaX: number; deltaY: number; deltaMode: number; clientX: number; clientY: number } & KeyModifiers;
  gesture: { phase: 'start' | 'change' | 'end'; scale: number; rotation: number; clientX: number; clientY: number };
  /** `phase` phân biệt keydown / keyup (giữ ⌥ để đo thì nhả phím phải biết). */
  key: { phase: 'down' | 'up'; key: string; code: string; repeat: boolean } & KeyModifiers;
}

/** Tin app → runtime. */
export interface AppMessageMap {
  'set-theme': { theme: RuntimeTheme };
  /** `accent`: màu accent của Studio (giá trị màu CSS) để runtime loé viền vùng `[data-nav]` ở chế độ Prototype. */
  'set-mode': { mode: RuntimeMode; accent?: string };
  'inspect-node': { node: string };
  'select-relative': { from: string; direction: 'parent' | 'child' | 'prev' | 'next' };
  'resolve-anchors': { anchors: AnchorQuery[] };
  clear: Record<never, never>;
}

export type RuntimeMessageType = keyof RuntimeMessageMap;
export type AppMessageType = keyof AppMessageMap;

export interface RuntimeEnvelope {
  source: typeof RUNTIME_SOURCE;
  version: typeof RUNTIME_PROTOCOL_VERSION;
  /** Id frame (`data-frame` của script runtime); rỗng khi không biết. */
  frame: string;
  mode: string;
}

export interface AppEnvelope {
  source: typeof APP_SOURCE;
  version: typeof RUNTIME_PROTOCOL_VERSION;
}

export type RuntimeMessage = { [K in RuntimeMessageType]: RuntimeEnvelope & { type: K } & RuntimeMessageMap[K] }[RuntimeMessageType];
export type AppMessage = { [K in AppMessageType]: AppEnvelope & { type: K } & AppMessageMap[K] }[AppMessageType];

const RUNTIME_TYPES: ReadonlySet<string> = new Set<RuntimeMessageType>([
  'ready', 'error', 'hover', 'select', 'inspect', 'anchor-hit', 'anchors-resolved', 'nav', 'dead-click', 'hotspots', 'wheel', 'gesture', 'key',
]);
const APP_TYPES: ReadonlySet<string> = new Set<AppMessageType>([
  'set-theme', 'set-mode', 'inspect-node', 'select-relative', 'resolve-anchors', 'clear',
]);

/** Phần của `MessageEvent` mà hàm kiểm tin dùng (không cần DOM). */
export interface MessageEventLike {
  origin: string;
  source: unknown;
  data: unknown;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** Tin đúng nguồn (`source`), đúng `version`, `type` có trong giao thức; chưa kiểm phần dữ liệu riêng của từng tin. */
const hasEnvelope = (data: unknown, source: string, types: ReadonlySet<string>): data is Record<string, unknown> =>
  isRecord(data) && data.source === source && data.version === RUNTIME_PROTOCOL_VERSION && typeof data.type === 'string' && types.has(data.type);

export interface RuntimeMessageSource {
  /** Origin của frame (cổng 4318). */
  origin: string;
  /** `contentWindow` của đúng iframe đang nghe; `null` (iframe đã gỡ) thì bỏ mọi tin. */
  contentWindow: unknown;
}

/**
 * Phía app: nhận tin từ runtime hoặc `null`. Bỏ tin sai `event.origin`, sai `data.source`,
 * không phải từ `contentWindow` của iframe này, hoặc `version` khác.
 */
export function acceptRuntimeMessage(event: MessageEventLike, from: RuntimeMessageSource): RuntimeMessage | null {
  if (event.origin !== from.origin) return null;
  if (from.contentWindow == null || event.source !== from.contentWindow) return null;
  if (!hasEnvelope(event.data, RUNTIME_SOURCE, RUNTIME_TYPES)) return null;
  return event.data as unknown as RuntimeMessage;
}

/** Phía runtime: nhận tin từ app hoặc `null`. Chỉ nhận từ cửa sổ cha, đúng `origin` của app, đúng `version`. */
export function acceptAppMessage(event: MessageEventLike, parent: unknown, appOrigin: string): AppMessage | null {
  if (event.origin !== appOrigin || event.source !== parent) return null;
  if (!hasEnvelope(event.data, APP_SOURCE, APP_TYPES)) return null;
  return event.data as unknown as AppMessage;
}

/** Dựng tin app → runtime đúng phong bì. */
export function appMessage<K extends AppMessageType>(type: K, data: AppMessageMap[K]): AppMessage {
  return { source: APP_SOURCE, version: RUNTIME_PROTOCOL_VERSION, type, ...data } as unknown as AppMessage;
}
