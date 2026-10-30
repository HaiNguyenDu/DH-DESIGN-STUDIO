import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ChromiumPool } from './chromium-pool.js';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (data: Buffer) => {
  let c = 0xffffffff;
  for (const byte of data) c = (crcTable[(c ^ byte) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type: string, data: Buffer) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const head = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(body));
  return Buffer.concat([head, body, tail]);
};

/** PNG đỏ đặc `size × size` (RGB). Kích thước lớn thì file nhỏ nhưng giải mã tốn thời gian. */
function solidRedPng(size: number): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.alloc(1 + size * 3);
  for (let x = 0; x < size; x += 1) row[1 + x * 3] = 255;
  const raw = Buffer.alloc(row.length * size);
  for (let y = 0; y < size; y += 1) row.copy(raw, y * row.length);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 1 })), chunk('IEND', Buffer.alloc(0))]);
}

describe('ChromiumPool chờ runtime ready rồi mới chụp', () => {
  let dir: string;
  const pool = new ChromiumPool({ pages: 1, jobTimeoutMs: 30_000 });

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'studio-renderer-'));
    await mkdir(join(dir, 'screens/S01'), { recursive: true });
    await writeFile(join(dir, 'screens/S01/heavy.png'), solidRedPng(6000));
    await writeFile(
      join(dir, 'screens/S01/index.html'),
      `<!doctype html><html><head><style>html,body{margin:0;background:#fff}img{display:block;width:100px;height:100px}</style></head>
<body><img src="heavy.png" alt=""><div id="marker" style="width:100px;height:100px;background:#fff"></div>
<script>addEventListener('load',()=>{if(window.__studio)document.getElementById('marker').style.background='#00ff00'})</script></body></html>`,
    );
    await pool.start();
  });

  afterAll(async () => {
    await pool.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('frame có ảnh nặng thì ảnh chụp không bị trống, và runtime đã được nạp', async () => {
    const output = await pool.render({
      frame: 'S01',
      version: '0123456789ab',
      theme: 'light',
      projectDir: dir,
      file: join(dir, 'screens/S01/index.html'),
      device: 'phone',
      width: 200,
      height: 300,
    });

    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      const pixels = await page.evaluate(async (base64) => {
        const image = new Image();
        image.src = `data:image/png;base64,${base64}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d') as CanvasRenderingContext2D;
        context.drawImage(image, 0, 0);
        // Ảnh 2×: tâm của ảnh nặng ở (100, 100), tâm của khối đánh dấu ở (100, 300).
        const at = (x: number, y: number) => Array.from(context.getImageData(x, y, 1, 1).data);
        return { image: at(100, 100), marker: at(100, 300) };
      }, Buffer.from(output.images['2x']).toString('base64'));
      expect(pixels.image).toEqual([255, 0, 0, 255]);
      expect(pixels.marker).toEqual([0, 255, 0, 255]);
    } finally {
      await browser.close();
    }
  }, 60_000);
});
