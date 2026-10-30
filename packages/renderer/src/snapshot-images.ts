import type { SnapshotLevelName } from '@studio/contract';
import sharp from 'sharp';

/** Cạnh của từng mức so với kích thước frame (CSS px): 2x là ảnh gốc, 1x bằng frame, 0.25x bằng một phần tư. */
const SCALE: Record<Exclude<SnapshotLevelName, '2x'>, number> = { '1x': 1, '0.25x': 0.25 };
const WEBP_QUALITY = 80;

/** Từ ảnh chụp 2x (PNG) sinh hai mức WebP nhỏ hơn. Kích thước làm tròn, tối thiểu 1 px. */
export async function buildSnapshotImages(png: Uint8Array, width: number, height: number): Promise<Record<SnapshotLevelName, Uint8Array>> {
  const resize = (scale: number) =>
    sharp(png)
      .resize(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)), { fit: 'fill' })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer();
  const [x1, quarter] = await Promise.all([resize(SCALE['1x']), resize(SCALE['0.25x'])]);
  return { '2x': png, '1x': x1, '0.25x': quarter };
}

/** Ảnh 1x dạng PNG từ ảnh chụp 2x. */
export const buildPng1x = (png: Uint8Array, width: number, height: number): Promise<Uint8Array> =>
  sharp(png).resize(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)), { fit: 'fill' }).png().toBuffer();
