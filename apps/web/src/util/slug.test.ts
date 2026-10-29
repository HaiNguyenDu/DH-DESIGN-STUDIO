import { describe, expect, it } from 'vitest';
import { DEVICES, deviceList, devicesFor } from './devices.js';
import { isValidSlug, slugify } from './slug.js';

describe('slugify (bản của web, cùng luật với packages/core)', () => {
  it('bỏ dấu tiếng Việt, đ thành d, gộp ký tự lạ thành một gạch', () => {
    expect(slugify('Học lái ô tô')).toBe('hoc-lai-o-to');
    expect(slugify('Đường trường')).toBe('duong-truong');
    expect(slugify('  Việc   cá nhân!! ')).toBe('viec-ca-nhan');
  });

  it('isValidSlug theo hợp đồng', () => {
    expect(isValidSlug('hoc-lai-o-to')).toBe(true);
    expect(isValidSlug('Hoc')).toBe(false);
    expect(isValidSlug('a--b')).toBe(false);
    expect(isValidSlug('-a')).toBe(false);
  });
});

describe('thiết bị theo nền tảng', () => {
  it('Android chỉ có thiết bị Android, Cả hai có đủ', () => {
    expect(devicesFor('android').every((device) => device.platform === 'android')).toBe(true);
    expect(devicesFor('both')).toHaveLength(DEVICES.length);
  });

  it('danh sách gửi server có thiết bị mặc định đứng đầu và không lặp', () => {
    const list = deviceList('both', 'ios-pro');
    expect(list[0]).toBe('ios-pro');
    expect(new Set(list).size).toBe(list.length);
    expect(list).toHaveLength(DEVICES.length);
  });
});
