import { execFileSync } from 'node:child_process';
import type { NetworkInterfaceInfo } from 'node:os';

export type NetworkInterfaces = Record<string, NetworkInterfaceInfo[] | undefined>;

const PREFERRED_INTERFACE = 'en0';
/** VPN (utun), AirDrop/AWDL (awdl, llw), virtual machine and Docker bridges (bridge, vmnet), Apple internal (anpi). */
const SKIPPED_INTERFACE = /^(utun|awdl|llw|bridge|vmnet|anpi)/;

/** 10/8, 172.16/12, 192.168/16 (RFC 1918); 169.254/16 and 100.64/10 fall outside these ranges. */
export function isPrivateIpv4(address: string): boolean {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || !parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) return false;
  const [a, b] = parts as [number, number];
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

const isUsableIpv4 = (info: NetworkInterfaceInfo): boolean =>
  // Node < 18.4 returns 'IPv4', newer versions return the number 4.
  (info.family === 'IPv4' || (info.family as string | number) === 4) && !info.internal && isPrivateIpv4(info.address);

/**
 * Usable LAN addresses, best first: private IPv4 only, skipping VPN/bridge interfaces.
 * Order: the default-route interface, then en0 (when the default route goes through a skipped VPN), then the rest by name.
 */
export function listLanAddresses(interfaces: NetworkInterfaces, defaultInterface?: string): string[] {
  const candidates = (name: string) => (SKIPPED_INTERFACE.test(name) ? [] : (interfaces[name] ?? []).filter(isUsableIpv4).map((info) => info.address));
  const order = new Set([...(defaultInterface ? [defaultInterface] : []), PREFERRED_INTERFACE, ...Object.keys(interfaces).sort()]);
  return [...new Set([...order].flatMap(candidates))];
}

/** Picks the best LAN address (see `listLanAddresses`); null if there is no network. */
export function pickLanAddress(interfaces: NetworkInterfaces, defaultInterface?: string): string | null {
  return listLanAddresses(interfaces, defaultInterface)[0] ?? null;
}

/** Interface of the default route (`route -n get default` on macOS, `ip route show default` on Linux); undefined if unknown. */
export function readDefaultInterface(): string | undefined {
  const run = (command: string, args: string[]) => {
    try {
      return execFileSync(command, args, { encoding: 'utf8', timeout: 1000, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      return '';
    }
  };
  if (process.platform === 'darwin') return /^\s*interface:\s*(\S+)/m.exec(run('route', ['-n', 'get', 'default']))?.[1];
  if (process.platform === 'linux') return /\bdev\s+(\S+)/.exec(run('ip', ['route', 'show', 'default']))?.[1];
  return undefined;
}
