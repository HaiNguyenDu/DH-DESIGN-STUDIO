import { expect, type FrameLocator, type Locator, type Page } from '@playwright/test';
import { WS, PROJECT } from './env.js';
import { frameSlot, gotoFrame, gotoView, rectOf, settle } from './canvas.js';
import { request } from './studio.js';

export type Mode = 'view' | 'inspect' | 'comment';
export type Box = { x: number; y: number; width: number; height: number };

export const MODE_LABEL: Record<Mode, string> = { view: 'Xem', inspect: 'Inspect', comment: 'Góp ý' };

/** Iframe thật của một frame (đã vào chế độ live). */
export const liveFrame = (page: Page, id: string): FrameLocator => page.frameLocator(`.frame-slot[data-frame="${id}"] iframe`);
export const nodeIn = (page: Page, frame: string, node: string): Locator => liveFrame(page, frame).locator(`[data-node="${node}"]`);

/** Đưa camera tới frame ở zoom `z` rồi chờ iframe ready (ảnh đã được gỡ). */
export async function openLive(page: Page, frame: string, z = 1, extra = ''): Promise<void> {
  await gotoFrame(page, frame, z, extra);
  const slot = frameSlot(page, frame);
  await expect(slot.locator('iframe')).toHaveCSS('opacity', '1');
  await expect(slot.locator('img')).toHaveCount(0);
  await settle(page);
}

export async function setMode(page: Page, mode: Mode): Promise<void> {
  await page.getByRole('radio', { name: new RegExp(MODE_LABEL[mode]) }).click();
  await expect(page.getByRole('radio', { name: new RegExp(MODE_LABEL[mode]) })).toBeChecked();
}

export const centreOf = (box: Box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

/** Hộp của một phần tử trong iframe theo CSS px của frame (không phụ thuộc zoom). */
export async function cssRect(page: Page, frame: string, node: string): Promise<Box> {
  return nodeIn(page, frame, node).evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  });
}

/**
 * Điểm trên màn hình nằm trong phần tử. Mặc định là tâm; `edge` lệch về mép phải để không trúng phần tử con
 * (hộp S07.optionA có chữ và ô khoá ở giữa, nên tâm của nó thuộc về S07.optionAText).
 */
export async function pointOn(page: Page, frame: string, node: string, edge = false): Promise<{ x: number; y: number }> {
  const box = await rectOf(nodeIn(page, frame, node));
  return edge ? { x: box.x + box.width - Math.min(8, box.width / 4), y: box.y + box.height / 2 } : centreOf(box);
}

export async function hoverNode(page: Page, frame: string, node: string, edge = false): Promise<void> {
  const at = await pointOn(page, frame, node, edge);
  await page.mouse.move(at.x, at.y);
}

export async function clickNode(page: Page, frame: string, node: string, edge = false): Promise<void> {
  const at = await pointOn(page, frame, node, edge);
  await page.mouse.move(at.x, at.y);
  await page.mouse.click(at.x, at.y);
}

/** Như `openLive` nhưng camera đặt sao cho phần tử `node` ở giữa màn hình (để zoom lớn vẫn thấy phần tử). */
export async function openLiveOn(page: Page, frame: string, node: string, z: number): Promise<void> {
  await openLive(page, frame, 1);
  const origin = await frameOrigin(frame);
  const rect = await cssRect(page, frame, node);
  await gotoView(page, z, origin.x + rect.x + rect.width / 2, origin.y + rect.y + rect.height / 2);
  const slot = frameSlot(page, frame);
  await expect(slot.locator('iframe')).toHaveCSS('opacity', '1');
  await expect(slot.locator('img')).toHaveCount(0);
  await settle(page);
}

/** Giữ iframe ở tiêu điểm: phím gõ sau đó đi qua runtime, không qua trang cha. */
export async function focusInFrame(page: Page, frame: string): Promise<void> {
  await liveFrame(page, frame).locator('html').evaluate((element) => element.ownerDocument.defaultView?.focus());
}

/** Góc trên trái (toạ độ thế giới) của frame. */
export async function frameOrigin(id: string): Promise<{ x: number; y: number }> {
  const canvas = await request<{ pages: Array<{ frames: Array<{ id: string; x: number; y: number }> }> }>('GET', `/api/projects/${WS}/${PROJECT}/canvas`);
  const frame = canvas.json.pages.flatMap((page) => page.frames).find((candidate) => candidate.id === id);
  if (!frame) throw new Error(`Không có frame ${id}`);
  return { x: frame.x, y: frame.y };
}
