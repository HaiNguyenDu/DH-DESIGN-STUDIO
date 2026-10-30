import type { NetworkInterfaceInfo } from 'node:os';
import { describe, expect, it } from 'vitest';
import { pickLanAddress } from '../src/lan/lan-address.js';

const v4 = (address: string, internal = false): NetworkInterfaceInfo => ({
  address,
  netmask: '255.255.255.0',
  family: 'IPv4',
  mac: '00:00:00:00:00:00',
  internal,
  cidr: `${address}/24`,
});

const v6 = (address: string): NetworkInterfaceInfo => ({
  address,
  netmask: 'ffff:ffff:ffff:ffff::',
  family: 'IPv6',
  mac: '00:00:00:00:00:00',
  internal: false,
  cidr: `${address}/64`,
  scopeid: 0,
});

describe('pickLanAddress (chọn IP LAN)', () => {
  it('ưu tiên IPv4 không internal của en0', () => {
    expect(
      pickLanAddress({
        bridge0: [v4('10.0.0.5')],
        en0: [v6('fe80::1'), v4('192.168.1.20')],
        lo0: [v4('127.0.0.1', true)],
      }),
    ).toBe('192.168.1.20');
  });

  it('không có en0 thì lấy interface đầu theo thứ tự tên', () => {
    expect(pickLanAddress({ wlan1: [v4('10.0.0.9')], eth0: [v4('192.168.0.3')] })).toBe('192.168.0.3');
  });

  it('bỏ qua loopback/internal, IPv6 và link-local 169.254.x.x', () => {
    expect(
      pickLanAddress({
        lo0: [v4('127.0.0.1', true)],
        en0: [v4('169.254.10.2'), v6('fe80::2')],
        en1: [v4('192.168.2.7')],
      }),
    ).toBe('192.168.2.7');
  });

  it('chấp nhận family dạng số 4', () => {
    const info = { ...v4('192.168.5.5'), family: 4 } as unknown as NetworkInterfaceInfo;
    expect(pickLanAddress({ en0: [info] })).toBe('192.168.5.5');
  });

  it('không có mạng thì trả null', () => {
    expect(pickLanAddress({})).toBeNull();
    expect(pickLanAddress({ lo0: [v4('127.0.0.1', true)], en0: undefined, utun0: [v6('fd00::1')] })).toBeNull();
  });

  it('không bao giờ trả địa chỉ wildcard', () => {
    const picked = pickLanAddress({ en0: [v4('192.168.1.2')] });
    expect(picked).not.toBe('0.0.0.0');
    expect(picked).not.toBe('::');
  });
});
