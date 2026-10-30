import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

const bundle = new URL('../../dist/runtime.js', import.meta.url);

// Chạy sau `npm run prepare:dist` (pretest): đọc bản đã build.
describe('AC9: kích thước runtime', () => {
  it('dist/runtime.js nén gzip dưới 15 KB', async () => {
    const gzipped = gzipSync(await readFile(bundle)).length;
    expect(gzipped).toBeGreaterThan(0);
    expect(gzipped).toBeLessThan(15 * 1024);
  });

  it('bundle không kéo zod', async () => {
    expect(await readFile(bundle, 'utf8')).not.toMatch(/zod/i);
  });
});
