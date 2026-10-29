import type { Project } from '@studio/contract';

type Device = Project['devices'][number];

/** Số theo bảng thiết bị ở docs/03 mục 4. `bottom` là chiều cao vùng đáy hệ thống, `target` là ô bấm tối thiểu. */
export const DEVICES: Record<Device, { width: number; height: number; statusBar: number; bottom: number; safeBottom: number; target: number }> = {
  'android-medium': { width: 412, height: 915, statusBar: 32, bottom: 24, safeBottom: 24, target: 48 },
  'android-compact': { width: 360, height: 800, statusBar: 32, bottom: 24, safeBottom: 24, target: 48 },
  'ios-standard': { width: 393, height: 852, statusBar: 54, bottom: 34, safeBottom: 34, target: 44 },
  'ios-pro': { width: 402, height: 874, statusBar: 62, bottom: 34, safeBottom: 34, target: 44 },
  'ios-se': { width: 375, height: 667, statusBar: 20, bottom: 0, safeBottom: 0, target: 44 },
};

const deviceRules = () =>
  Object.entries(DEVICES)
    .map(
      ([id, d]) => `html[data-device="${id}"] {
  --device-width: ${d.width}px;
  --device-height: ${d.height}px;
  --device-status-bar: ${d.statusBar}px;
  --device-bottom: ${d.bottom}px;
  --device-safe-bottom: ${d.safeBottom}px;
  --device-min-target: ${d.target}px;
}
`,
    )
    .join('\n');

/** `system/base.css`: reset, khung frame, status bar, thanh cử chỉ / home indicator, vùng cuộn. */
export const BASE_CSS = `/* Reset, khung frame và phần tử hệ thống. Màu và khoảng cách lấy từ tokens.css. */
*, *::before, *::after { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { background-color: var(--color-bg-canvas); color: var(--color-text-primary); font-family: var(--type-body-font-family); font-size: var(--type-body-font-size); line-height: var(--type-body-line-height); }
button { font: inherit; color: inherit; background: none; border: 0; padding: 0; }

${deviceRules()}
.frame {
  display: flex;
  flex-direction: column;
  position: relative;
  width: var(--device-width);
  height: var(--device-height);
  overflow: hidden;
  background-color: var(--color-bg-canvas);
}

.scroll { flex: 1; display: flex; flex-direction: column; overflow: auto; min-height: 0; }

.c-status-bar { height: var(--device-status-bar); flex: none; background-color: var(--color-bg-canvas); }
.c-gesture-bar { height: var(--device-bottom); flex: none; background-color: var(--color-bg-canvas); }
.c-home-indicator { height: var(--device-safe-bottom); flex: none; background-color: var(--color-bg-canvas); }
`;
