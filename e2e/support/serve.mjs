// Server Studio cho e2e: STUDIO_HOME tạm (rỗng lúc đầu), cổng riêng. Renderer thật cho project thường;
// project có slug bắt đầu bằng `perf-` dùng ảnh giả để 60 frame không làm chậm bộ test.
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';
import { startServer } from '../../apps/server/dist/main.js';
import { ChromiumPool } from '../../packages/renderer/dist/index.js';

const home = process.env.STUDIO_HOME;
if (!home) throw new Error('Cần STUDIO_HOME');
await rm(home, { recursive: true, force: true });
await mkdir(home, { recursive: true });
// STUDIO_SEED (E2E of LAN viewing): start from a copy of this home instead of an empty one.
if (process.env.STUDIO_SEED) await cp(process.env.STUDIO_SEED, home, { recursive: true });
// Test khởi động lại server (e4-perf, AC7) lấy pid từ file này, gửi SIGUSR2 rồi chờ file `.boots` tăng.
await writeFile(`${home}.pid`, String(process.pid));
let boots = 0;
const announce = () => writeFile(`${home}.boots`, String((boots += 1)));

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (data) => {
  let c = 0xffffffff;
  for (const byte of data) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const head = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(body));
  return Buffer.concat([head, body, tail]);
};
/** PNG 412 × 915 xám nhạt có vài dải màu, đủ để ảnh chụp giả có kích thước và nội dung thật. */
function stubPng(width = 412, height = 915) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.alloc(1 + width * 3, 0xee);
  row[0] = 0;
  const raw = Buffer.alloc(row.length * height);
  for (let y = 0; y < height; y += 1) {
    row.copy(raw, y * row.length);
    if (y % 120 < 32) for (let x = 1; x < row.length; x += 3) raw[y * row.length + x] = 0xc8;
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 1 })), chunk('IEND', Buffer.alloc(0))]);
}
const STUB = stubPng();

// Số lần renderer được gọi (mọi project), để test AC7 phân biệt "render lại" với "báo lại ảnh đã có trong cache".
let renders = 0;
// Mỗi lần dựng server có một pool Chromium mới: core đóng renderer khi `stop()`, pool đã đóng không dùng lại được.
const makeRenderer = () => {
  const real = new ChromiumPool({ pages: 3 });
  return {
    concurrency: 3,
    start: () => real.start(),
    close: () => real.close(),
    render: async (request) => {
      renders += 1;
      void writeFile(`${home}.renders`, String(renders));
      if (!request.projectDir.includes('/projects/perf-')) return real.render(request);
      return {
        images: { '2x': STUB, '1x': STUB, '0.25x': STUB },
        nodes: { schemaVersion: 1, frame: request.frame, version: request.version, theme: request.theme, nodes: {} },
        checks: { schemaVersion: 1, frame: request.frame, version: request.version, theme: request.theme, ranAt: new Date().toISOString(), findings: [], counts: { block: 0, should: 0, hint: 0 } },
      };
    },
  };
};

const boot = () =>
  startServer({
    home,
    port: Number(process.env.STUDIO_API_PORT),
    framePort: Number(process.env.STUDIO_FRAME_PORT),
    logger: false,
    core: { renderer: makeRenderer() },
    // Không có STUDIO_LAN_HOST thì server tự chọn IP LAN của máy (như `studio` thật); cổng LAN luôn theo env để không đụng 4317/4318.
    lan: {
      host: process.env.STUDIO_LAN_HOST || undefined,
      port: process.env.STUDIO_LAN_PORT ? Number(process.env.STUDIO_LAN_PORT) : undefined,
      framePort: process.env.STUDIO_LAN_FRAME_PORT ? Number(process.env.STUDIO_LAN_FRAME_PORT) : undefined,
    },
  });
let server = await boot();
await announce();
console.log(`e2e server: http://127.0.0.1:${server.port} (frame ${server.framePort}), home ${home}`);
// SIGUSR2: dừng server rồi dựng lại với cùng STUDIO_HOME (không xoá), cache .studio còn trên đĩa.
process.on('SIGUSR2', () => {
  void server.stop().then(async () => {
    server = await boot();
    await announce();
    console.log('e2e server: đã khởi động lại với cùng STUDIO_HOME');
  });
});
const stop = () => server.stop().then(() => process.exit(0), () => process.exit(1));
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
