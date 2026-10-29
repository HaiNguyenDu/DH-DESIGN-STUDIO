// Server Studio cho e2e: STUDIO_HOME tạm (rỗng lúc đầu), cổng riêng. Renderer thật cho project thường;
// project có slug bắt đầu bằng `perf-` dùng ảnh giả để 60 frame không làm chậm bộ test.
import { mkdir, rm } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';
import { startServer } from '../../apps/server/dist/main.js';
import { ChromiumPool } from '../../packages/renderer/dist/index.js';

const home = process.env.STUDIO_HOME;
if (!home) throw new Error('Cần STUDIO_HOME');
await rm(home, { recursive: true, force: true });
await mkdir(home, { recursive: true });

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

const real = new ChromiumPool({ pages: 3 });
const renderer = {
  concurrency: 3,
  start: () => real.start(),
  close: () => real.close(),
  render: async (request) => {
    if (!request.projectDir.includes('/projects/perf-')) return real.render(request);
    return {
      png: STUB,
      checks: { schemaVersion: 1, frame: request.frame, version: request.version, theme: request.theme, ranAt: new Date().toISOString(), findings: [], counts: { block: 0, should: 0, hint: 0 } },
    };
  },
};

const server = await startServer({
  home,
  port: Number(process.env.STUDIO_API_PORT),
  framePort: Number(process.env.STUDIO_FRAME_PORT),
  logger: false,
  core: { renderer },
});
console.log(`e2e server: http://127.0.0.1:${server.port} (frame ${server.framePort}), home ${home}`);
const stop = () => server.stop().then(() => process.exit(0), () => process.exit(1));
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
