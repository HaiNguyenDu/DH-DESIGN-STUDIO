import type { ClientRequest } from 'node:http';
import react from '@vitejs/plugin-react';
import { defineConfig, type ProxyOptions } from 'vite';

/** Cổng app (API + WS + ảnh chụp) mà dev server chuyển tiếp tới; frame origin do trình duyệt gọi thẳng. */
const apiPort = process.env['STUDIO_API_PORT'] ?? '4317';
const webPort = Number(process.env['STUDIO_WEB_PORT'] ?? 5173);
const target = `http://127.0.0.1:${apiPort}`;
const viteOrigins = new Set([`http://127.0.0.1:${webPort}`, `http://localhost:${webPort}`]);

// Server từ chối Origin lạ ở request ghi và ở WS upgrade. Proxy chỉ đổi Origin của chính trang Vite sang origin của server;
// Origin khác (trang lạ gọi vào cổng Vite) giữ nguyên để server trả 403. Host vẫn do `changeOrigin` đặt về cổng app.
const originToServer = (proxyReq: ClientRequest): void => {
  const origin = proxyReq.getHeader('origin');
  if (typeof origin === 'string' && viteOrigins.has(origin.toLowerCase()) && !proxyReq.headersSent) proxyReq.setHeader('origin', target);
};

const proxy: ProxyOptions = {
  target,
  changeOrigin: true,
  configure: (instance) => {
    instance.on('proxyReq', originToServer);
    instance.on('proxyReqWs', originToServer);
  },
};

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: webPort,
    strictPort: true,
    proxy: {
      '/api': proxy,
      '/snapshots': proxy,
      '/ws': { ...proxy, ws: true },
    },
  },
});
