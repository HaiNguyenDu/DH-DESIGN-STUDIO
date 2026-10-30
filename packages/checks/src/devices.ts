import type { Screen } from '@studio/contract';

export type DeviceId = Screen['device'];

/** Thiết bị theo docs/03 mục 4. */
export interface DeviceSpec {
  id: DeviceId;
  width: number;
  height: number;
  statusBar: number;
  /** Chiều cao thanh cử chỉ / home indicator ở đáy. */
  bottom: number;
  /** Ô bấm tối thiểu, vuông. */
  minTarget: number;
}

export const DEVICES: Record<DeviceId, DeviceSpec> = {
  'android-medium': { id: 'android-medium', width: 412, height: 915, statusBar: 32, bottom: 24, minTarget: 48 },
  'android-compact': { id: 'android-compact', width: 360, height: 800, statusBar: 32, bottom: 24, minTarget: 48 },
  'ios-standard': { id: 'ios-standard', width: 393, height: 852, statusBar: 54, bottom: 34, minTarget: 44 },
  'ios-pro': { id: 'ios-pro', width: 402, height: 874, statusBar: 62, bottom: 34, minTarget: 44 },
  'ios-se': { id: 'ios-se', width: 375, height: 667, statusBar: 20, bottom: 0, minTarget: 44 },
};

/**
 * Thông số của thiết bị. Mã thiết bị ngoài hợp đồng (renderer nhận kích thước từ người gọi) thì lấy cỡ thật của
 * viewport và vùng an toàn của Android medium, để bộ kiểm vẫn chạy được.
 */
export function deviceSpec(device: string, viewport: { width: number; height: number } | null): DeviceSpec {
  const known = (DEVICES as Record<string, DeviceSpec | undefined>)[device];
  if (known) return known;
  return { ...DEVICES['android-medium'], ...(viewport ?? {}) };
}
