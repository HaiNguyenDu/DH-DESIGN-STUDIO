import type { NetworkInterfaceInfo } from 'node:os';

export type NetworkInterfaces = Record<string, NetworkInterfaceInfo[] | undefined>;

const PREFERRED_INTERFACE = 'en0';

const isUsableIpv4 = (info: NetworkInterfaceInfo): boolean =>
  // Node < 18.4 returns 'IPv4', newer versions return the number 4.
  (info.family === 'IPv4' || (info.family as string | number) === 4) &&
  !info.internal &&
  !info.address.startsWith('169.254.');

/** Picks a non-internal IPv4 address, preferring en0; null if there is no network. */
export function pickLanAddress(interfaces: NetworkInterfaces): string | null {
  const candidates = (name: string) => (interfaces[name] ?? []).filter(isUsableIpv4);
  const preferred = candidates(PREFERRED_INTERFACE)[0];
  if (preferred) return preferred.address;
  for (const name of Object.keys(interfaces).sort()) {
    const found = candidates(name)[0];
    if (found) return found.address;
  }
  return null;
}
