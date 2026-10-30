import type { NetworkInterfaceInfo } from 'node:os';
import { describe, expect, it } from 'vitest';
import { isPrivateIpv4, listLanAddresses, pickLanAddress } from '../src/lan/lan-address.js';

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

  it('chỉ nhận IPv4 RFC 1918, bỏ 100.64/10 (CGNAT, Tailscale) và IP công khai', () => {
    expect(['10.1.2.3', '172.16.0.1', '172.31.255.254', '192.168.0.1'].every(isPrivateIpv4)).toBe(true);
    expect(['172.15.0.1', '172.32.0.1', '100.64.0.1', '169.254.1.1', '8.8.8.8', '192.169.0.1', 'abc'].some(isPrivateIpv4)).toBe(false);
    expect(pickLanAddress({ en0: [v4('100.100.1.2'), v4('203.0.113.5')], en1: [v4('192.168.1.9')] })).toBe('192.168.1.9');
  });

  it('bỏ interface utun, awdl, llw, bridge, vmnet, anpi kể cả khi có IP riêng', () => {
    const skipped = { utun3: [v4('10.8.0.2')], awdl0: [v4('192.168.9.1')], llw0: [v4('192.168.9.2')], bridge100: [v4('192.168.64.1')], vmnet8: [v4('172.16.5.1')], anpi0: [v4('192.168.7.1')] };
    expect(listLanAddresses(skipped)).toEqual([]);
    expect(pickLanAddress({ ...skipped, en7: [v4('192.168.1.50')] })).toBe('192.168.1.50');
  });

  it('ưu tiên interface của route mặc định, rồi en0, rồi theo tên', () => {
    const interfaces = { en0: [v4('192.168.1.20')], en8: [v4('10.0.0.8')], eth1: [v4('172.20.0.4')] };
    expect(listLanAddresses(interfaces, 'en8')).toEqual(['10.0.0.8', '192.168.1.20', '172.20.0.4']);
    expect(listLanAddresses(interfaces)).toEqual(['192.168.1.20', '10.0.0.8', '172.20.0.4']);
  });

  it('route mặc định qua VPN (utun) đã bị loại thì về en0', () => {
    expect(pickLanAddress({ utun4: [v4('10.8.0.2')], en0: [v4('192.168.1.20')], en1: [v4('10.0.0.3')] }, 'utun4')).toBe('192.168.1.20');
  });

  it('giả lập Mac có OrbStack và Docker: bỏ bridge, lấy Wi-Fi', () => {
    expect(
      pickLanAddress(
        { bridge100: [v4('192.168.215.1')], bridge101: [v4('172.17.0.1')], en0: [v4('192.168.1.24')], lo0: [v4('127.0.0.1', true)] },
        'en0',
      ),
    ).toBe('192.168.1.24');
  });
});
