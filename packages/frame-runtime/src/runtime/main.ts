/**
 * Runtime chèn vào mọi frame khi hiển thị (docs/04 mục 4): báo `ready` và lỗi, hit-test `data-node` (hover, chọn, neo comment),
 * rect và style kèm tên token tra ngược theo theme, giải neo comment, chuyển tiếp wheel/gesture/phím về cửa sổ cha.
 * Chế độ Prototype (`[data-nav]`): `prototype.ts`.
 */
import {
  acceptAppMessage,
  RUNTIME_PROTOCOL_VERSION,
  RUNTIME_SOURCE,
  type AnchorQuery,
} from '@studio/contract/runtime-messages';
import { lookupAnchors } from './anchors.js';
import { forwardInput, type Post } from './forward.js';
import { boxOf, findNode, infoOf, nodeOf, relativeOf, textOf } from './inspect.js';
import { initPrototype } from './prototype.js';
import { buildTokenTable, type TokenTable } from './tokens.js';

const script = document.currentScript as HTMLScriptElement | null;
const frame = script?.dataset.frame ?? '';
let mode: string = script?.dataset.mode ?? 'canvas';

const embedded = window.parent !== window;
/** Origin của app (trang chứa iframe): chỉ nhận tin từ đó. Safari/Chromium có `ancestorOrigins`, nơi khác lấy từ referrer. */
const appOrigin = (() => {
  if (location.ancestorOrigins?.length) return location.ancestorOrigins[0] ?? '';
  try {
    return new URL(document.referrer).origin;
  } catch {
    return '';
  }
})();

const send: Post = (type, data) => {
  if (!embedded) return;
  window.parent.postMessage({ source: RUNTIME_SOURCE, version: RUNTIME_PROTOCOL_VERSION, type, frame, mode, ...data }, appOrigin || '*');
};

/** Ảnh đã tải và giải mã xong (ảnh lỗi thì coi như xong, lỗi được báo riêng). */
const imagesLoaded = () =>
  Promise.all(
    Array.from(document.images, (img) =>
      img.complete ? img.decode().catch(() => undefined) : new Promise((done) => { img.onload = img.onerror = done; }).then(() => img.decode().catch(() => undefined)),
    ),
  );

/** Font và ảnh đã sẵn sàng. Tính lại ở mỗi lần gọi để bắt cả font/ảnh phát sinh sau khi đổi theme. */
const whenReady = async (): Promise<void> => {
  await document.fonts.ready;
  await imagesLoaded();
};

// Renderer (không có cửa sổ cha) chờ hàm này trước khi chụp.
(window as unknown as { __studio?: { whenReady: () => Promise<void> } }).__studio = { whenReady };

/** Theme của app đang xem: lấy từ `?theme=` lúc nạp, đổi được bằng tin `set-theme` của cửa sổ cha mà không nạp lại. */
const applyTheme = (theme: unknown) => {
  if (theme === 'light' || theme === 'dark') document.documentElement.setAttribute('data-theme', theme);
};
applyTheme(new URLSearchParams(location.search).get('theme'));

/** Bảng token dựng lười ở lần dùng đầu (stylesheet đã nạp), dựng lại mỗi khi đổi theme. */
let table: TokenTable | null = null;
const tokens = () => (table ??= buildTokenTable());

let hovered: Element | null = null;
let selected: Element | null = null;
const interactive = () => mode === 'inspect' || mode === 'comment';
const isQuery = (query: AnchorQuery) => typeof query?.id === 'string' && typeof query.node === 'string';

/** Chế độ Góp ý: con trỏ trong frame đổi thành dấu ghim (chữ thập), như ngoài frame. */
const markMode = () => {
  if (!document.getElementById('studio-mode-style')) {
    const style = document.createElement('style');
    style.id = 'studio-mode-style';
    style.textContent = 'html[data-studio-mode="comment"],html[data-studio-mode="comment"] *{cursor:crosshair !important}';
    document.head.append(style);
  }
  document.documentElement.setAttribute('data-studio-mode', mode);
};

const setHover = (element: Element | null) => {
  if (element === hovered) return;
  hovered = element;
  send('hover', { target: element && boxOf(element) });
};

const inspect = (element: Element | null) => {
  selected = element;
  send('inspect', { target: element && infoOf(element, tokens()) });
};

let sendHotspots = () => {};
let setAccent: (value: unknown) => void = () => {};

if (embedded) {
  forwardInput(send);
  ({ sendHotspots, setAccent } = initPrototype(send, () => mode === 'prototype'));

  document.addEventListener('mousemove', (event) => {
    if (interactive()) setHover(nodeOf(event.target));
  }, true);
  // `relatedTarget` rỗng: con trỏ rời khỏi cửa sổ của iframe.
  document.addEventListener('mouseout', (event) => {
    if (interactive() && !event.relatedTarget) setHover(null);
  }, true);

  // Ở Inspect và Góp ý, bấm chỉ để chọn/neo: chặn việc bấm thật của trang (nút, liên kết, [data-nav]).
  window.addEventListener('click', (event) => {
    if (!interactive()) return;
    event.preventDefault();
    event.stopPropagation();
    const element = nodeOf(event.target);
    if (mode === 'comment') {
      send('anchor-hit', { point: { x: event.clientX, y: event.clientY }, target: element && { ...boxOf(element), text: textOf(element) } });
    } else {
      selected = element;
      send('select', { target: element && infoOf(element, tokens()) });
    }
  }, true);

  window.addEventListener('message', (event) => {
    const message = acceptAppMessage(event, window.parent, appOrigin);
    if (!message) return;
    switch (message.type) {
      case 'set-theme':
        applyTheme(message.theme);
        table = null;
        tokens();
        // Đang chọn một phần tử: gửi lại hex và token theo theme mới để panel cập nhật mà không phải chọn lại.
        if (selected?.isConnected) inspect(selected);
        break;
      case 'set-mode':
        if (['view', 'inspect', 'comment', 'prototype'].includes(message.mode)) {
          mode = message.mode;
          hovered = null;
          setAccent(message.accent);
          markMode();
          sendHotspots();
        }
        break;
      case 'inspect-node':
        inspect(typeof message.node === 'string' ? findNode(message.node) : null);
        break;
      case 'select-relative': {
        const from = typeof message.from === 'string' ? findNode(message.from) : null;
        inspect((from && relativeOf(from, message.direction)) ?? from);
        break;
      }
      case 'resolve-anchors':
        send('anchors-resolved', { results: lookupAnchors(Array.isArray(message.anchors) ? message.anchors.filter(isQuery) : []) });
        break;
      case 'clear':
        hovered = selected = null;
        break;
    }
  });
}

window.addEventListener('error', (event) => send('error', { message: event.message }));
window.addEventListener('load', () => {
  void whenReady().then(() => {
    send('ready', {});
    sendHotspots();
  });
});
