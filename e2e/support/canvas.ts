import { expect, type Locator, type Page } from '@playwright/test';
import { PROJECT, WS } from './env.js';
import { request } from './studio.js';

export const canvasUrl = (query = '', workspace = WS, project = PROJECT) => `/${workspace}/${project}${query ? `?${query}` : ''}`;

export const canvasOf = (page: Page): Locator => page.locator('main.canvas');
export const frameSlot = (page: Page, id: string): Locator => page.locator(`.frame-slot[data-frame="${id}"]`);

/** Mở canvas và chờ có frame và camera đứng yên. */
export async function openCanvas(page: Page, query = '', workspace = WS, project = PROJECT): Promise<void> {
  await page.goto(canvasUrl(query, workspace, project));
  await expect(page.locator('.frame-slot').first()).toBeVisible();
  await settle(page);
}

/** Chờ camera đứng yên: ô zoom không đổi trong 400 ms. */
export async function settle(page: Page): Promise<void> {
  let previous = '';
  await expect
    .poll(async () => {
      const current = await page.getByTestId('zoom-percent').innerText();
      const stable = current === previous;
      previous = current;
      return stable;
    }, { intervals: [400], timeout: 10_000 })
    .toBe(true);
}

export const zoomPercent = async (page: Page): Promise<number> => Number.parseInt(await page.getByTestId('zoom-percent').innerText(), 10);

export async function rectOf(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Phần tử không có hộp');
  return box;
}

export async function canvasCenter(page: Page): Promise<{ x: number; y: number }> {
  const box = await rectOf(canvasOf(page));
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Đặt camera bằng deep link (z, tâm thế giới), rồi chờ đứng yên. */
export async function gotoView(page: Page, z: number, cx: number, cy: number, extra = ''): Promise<void> {
  await openCanvas(page, `z=${z}&cx=${cx}&cy=${cy}${extra ? `&${extra}` : ''}`);
}

/** Tâm (thế giới) của một frame, lấy từ API canvas. */
export async function frameCenter(id: string, project = PROJECT): Promise<{ x: number; y: number; width: number; height: number }> {
  const canvas = await request<{ pages: Array<{ frames: Array<{ id: string; x: number; y: number; width: number; height: number }> }> }>('GET', `/api/projects/${WS}/${project}/canvas`);
  const frame = canvas.json.pages.flatMap((page) => page.frames).find((candidate) => candidate.id === id);
  if (!frame) throw new Error(`Không có frame ${id}`);
  return { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2, width: frame.width, height: frame.height };
}

/** Đặt camera sao cho tâm frame `id` ở giữa viewport với zoom `z`. */
export async function gotoFrame(page: Page, id: string, z: number, extra = ''): Promise<void> {
  const centre = await frameCenter(id);
  await gotoView(page, z, centre.x, centre.y, extra);
}

export interface WorldTransform {
  scale: number;
  x: number;
  y: number;
}

/** Transform tính được của `.canvas__world` (giá trị nội suy khi camera đang bay). */
export async function worldTransform(page: Page): Promise<WorldTransform> {
  return page.evaluate(() => {
    const matrix = new DOMMatrix(getComputedStyle(document.querySelector('.canvas__world') as HTMLElement).transform);
    return { scale: matrix.a, x: matrix.e, y: matrix.f };
  });
}

/** Tỉ lệ điểm ảnh khác nhau giữa hai ảnh PNG cùng kích thước (một điểm tính là khác khi lệch > `tolerance` ở một kênh). */
export async function pixelDiffRatio(page: Page, a: Buffer, b: Buffer, tolerance = 48): Promise<number> {
  return page.evaluate(
    async ([first, second, limit]) => {
      const load = async (base64: string) => {
        const image = new Image();
        image.src = `data:image/png;base64,${base64}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, canvas.width, canvas.height);
      };
      const [one, two] = await Promise.all([load(first as string), load(second as string)]);
      if (one.width !== two.width || one.height !== two.height) return 1;
      let different = 0;
      for (let i = 0; i < one.data.length; i += 4) {
        const delta = Math.max(Math.abs((one.data[i] ?? 0) - (two.data[i] ?? 0)), Math.abs((one.data[i + 1] ?? 0) - (two.data[i + 1] ?? 0)), Math.abs((one.data[i + 2] ?? 0) - (two.data[i + 2] ?? 0)));
        if (delta > (limit as number)) different += 1;
      }
      return different / (one.width * one.height);
    },
    [a.toString('base64'), b.toString('base64'), tolerance] as const,
  );
}
