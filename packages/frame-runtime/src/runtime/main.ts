/**
 * Runtime chèn vào mọi frame khi hiển thị (docs/04 mục 4). Ở mốc này chỉ báo `ready` và lỗi cho cửa sổ cha;
 * hit-test, tra token, neo comment, prototype và chuyển tiếp gesture thêm ở các mốc sau.
 */
const PROTOCOL_VERSION = 1;

const script = document.currentScript as HTMLScriptElement | null;
const frame = script?.dataset.frame ?? '';
const mode = script?.dataset.mode ?? 'canvas';

const send = (type: string, detail: Record<string, unknown> = {}) => {
  if (window.parent === window) return;
  window.parent.postMessage({ source: 'studio-runtime', version: PROTOCOL_VERSION, type, frame, mode, ...detail }, '*');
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
window.addEventListener('message', (event) => {
  const data = event.data as { source?: string; type?: string; theme?: unknown } | null;
  if (event.source === window.parent && data?.source === 'studio-app' && data.type === 'set-theme') applyTheme(data.theme);
});

window.addEventListener('error', (event) => send('error', { message: event.message }));
window.addEventListener('load', () => {
  void whenReady().then(() => send('ready'));
});
