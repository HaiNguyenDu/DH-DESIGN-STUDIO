import { fileURLToPath } from 'node:url';

/** Đường dẫn URL của runtime trên frame origin. */
export const RUNTIME_ROUTE = '/__studio/runtime.js';

/** File `runtime.js` đã build (`npm run build -w @studio/frame-runtime`), nằm cạnh file này trong `dist/`. */
export const runtimeFile = fileURLToPath(new URL('./runtime.js', import.meta.url));

/** Chèn script runtime trước `</body>` cuối cùng (không có thì nối vào cuối). */
export function injectRuntime(html: string, frameId: string | undefined): string {
  const attribute = frameId ? ` data-frame="${frameId}"` : '';
  const tag = `<script src="${RUNTIME_ROUTE}"${attribute} data-mode="canvas"></script>`;
  const close = html.search(/<\/body\s*>(?![\s\S]*<\/body\s*>)/i);
  return close === -1 ? html + tag : html.slice(0, close) + tag + html.slice(close);
}
