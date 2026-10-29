export type Platform = 'android' | 'ios';
export type PlatformChoice = Platform | 'both';

export type DeviceId = 'android-medium' | 'android-compact' | 'ios-standard' | 'ios-pro' | 'ios-se';

export interface DeviceOption {
  id: DeviceId;
  label: string;
  platform: Platform;
  width: number;
  height: number;
}

/** Thiết bị của hợp đồng (docs/03, `DeviceId`) với kích thước theo docs/02. */
export const DEVICES: readonly DeviceOption[] = [
  { id: 'android-medium', label: 'Android medium', platform: 'android', width: 412, height: 915 },
  { id: 'android-compact', label: 'Android compact', platform: 'android', width: 360, height: 800 },
  { id: 'ios-standard', label: 'iPhone standard', platform: 'ios', width: 393, height: 852 },
  { id: 'ios-pro', label: 'iPhone Pro', platform: 'ios', width: 402, height: 874 },
  { id: 'ios-se', label: 'iPhone SE', platform: 'ios', width: 375, height: 667 },
];

export const platformsOf = (choice: PlatformChoice): Platform[] => (choice === 'both' ? ['android', 'ios'] : [choice]);

export const devicesFor = (choice: PlatformChoice): DeviceOption[] => DEVICES.filter((device) => platformsOf(choice).includes(device.platform));

/** Danh sách thiết bị gửi lên server: thiết bị mặc định đứng đầu, kèm các thiết bị còn lại của nền tảng đã chọn. */
export function deviceList(choice: PlatformChoice, defaultDevice: DeviceId): DeviceId[] {
  return [defaultDevice, ...devicesFor(choice).map((device) => device.id).filter((id) => id !== defaultDevice)];
}
