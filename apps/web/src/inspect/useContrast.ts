import { useEffect, useMemo, useState } from 'react';
import { parseHex, worstContrast, type Contrast, type Raster } from './contrast.js';
import type { Box } from './measure.js';

/** Ảnh chụp 2x: một điểm ảnh bằng nửa CSS px. */
const SCALE = 2;
const CACHE_SIZE = 4;

const cache = new Map<string, Raster>();

/** Tải ảnh và đọc điểm ảnh; `null` khi ảnh chưa có (server chưa chụp xong) hoặc không giải mã được. Ảnh lỗi không vào cache nên thử lại được. */
async function loadRaster(url: string): Promise<Raster | null> {
  const hit = cache.get(url);
  if (hit) return hit;
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const bitmap = await createImageBitmap(await response.blob());
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const raster = context.getImageData(0, 0, canvas.width, canvas.height);
    cache.set(url, raster);
    if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value as string);
    return raster;
  } catch {
    return null;
  }
}

/**
 * Tương phản của chữ trên ảnh chụp 2x đúng phiên bản và theme (`url`). Chưa có ảnh thì `pending`; `retry` đổi (có `frame.snapshot` mới)
 * thì thử tải lại. Đổi `url` (theme, phiên bản) thì về `pending` ngay, không giữ tỉ lệ của ảnh cũ.
 */
export function useContrast(url: string | null, rect: Box, colorHex: string | undefined, retry: number): Contrast {
  const [loaded, setLoaded] = useState<{ url: string; raster: Raster } | null>(null);
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    void loadRaster(url).then((raster) => {
      if (!cancelled) setLoaded(raster ? { url, raster } : null);
    });
    return () => {
      cancelled = true;
    };
  }, [url, retry]);

  const { x, y, width, height } = rect;
  return useMemo<Contrast>(() => {
    const text = colorHex ? parseHex(colorHex) : null;
    if (!url || !text || loaded?.url !== url) return { status: 'pending' };
    return worstContrast(loaded.raster, { x, y, width, height }, SCALE, text);
  }, [url, loaded, colorHex, x, y, width, height]);
}
