import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  return {
    ...actual,
    randomBytes: vi.fn(actual.randomBytes),
    timingSafeEqual: vi.fn(actual.timingSafeEqual),
  };
});

const crypto = await import('node:crypto');
const { generateToken, LAN_TTL_MS, LanSessionStore } = await import('../src/lan/lan-session.js');

describe('LanSessionStore', () => {
  let now = 1_000_000;
  beforeEach(() => {
    now = 1_000_000;
    vi.mocked(crypto.randomBytes).mockClear();
    vi.mocked(crypto.timingSafeEqual).mockClear();
  });

  it('AC2: token base64url ≥ 128 bit, sinh bằng crypto.randomBytes', () => {
    const token = generateToken();
    expect(crypto.randomBytes).toHaveBeenCalledTimes(1);
    const bytes = vi.mocked(crypto.randomBytes).mock.calls[0]![0] as number;
    expect(bytes * 8).toBeGreaterThanOrEqual(128);
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(Buffer.from(token, 'base64url').length * 8).toBeGreaterThanOrEqual(128);
    expect(generateToken()).not.toBe(token);
  });

  it('AC2: expiresAt = now + 2 giờ theo clock tiêm vào', () => {
    expect(LAN_TTL_MS).toBe(2 * 60 * 60 * 1000);
    const store = new LanSessionStore({ now: () => now });
    const s = store.create('ws', 'p');
    expect(s.expiresAt).toBe(now + LAN_TTL_MS);
  });

  it('AC4: so khớp token bằng timingSafeEqual', () => {
    const store = new LanSessionStore({ now: () => now });
    const s = store.create('ws', 'p');
    expect(store.check(s.token)).toEqual({ ok: true, session: s });
    expect(crypto.timingSafeEqual).toHaveBeenCalled();
  });

  it('AC4: token thiếu/rỗng/lạ trả LAN_TOKEN_INVALID', () => {
    const store = new LanSessionStore({ now: () => now });
    store.create('ws', 'p');
    expect(store.check(null)).toEqual({ ok: false, code: 'LAN_TOKEN_INVALID' });
    expect(store.check(undefined)).toEqual({ ok: false, code: 'LAN_TOKEN_INVALID' });
    expect(store.check('')).toEqual({ ok: false, code: 'LAN_TOKEN_INVALID' });
    expect(store.check(generateToken())).toEqual({ ok: false, code: 'LAN_TOKEN_INVALID' });
  });

  it('AC5: tiến clock đủ 2 giờ thì LAN_LINK_EXPIRED', () => {
    const store = new LanSessionStore({ now: () => now });
    const s = store.create('ws', 'p');
    now += LAN_TTL_MS - 1;
    expect(store.check(s.token).ok).toBe(true);
    now += 1;
    expect(store.check(s.token)).toEqual({ ok: false, code: 'LAN_LINK_EXPIRED' });
  });

  it('AC5: token bị thay hoặc thu hồi trả LAN_LINK_EXPIRED', () => {
    const store = new LanSessionStore({ now: () => now });
    const first = store.create('ws', 'p');
    const second = store.create('ws', 'p');
    expect(second.token).not.toBe(first.token);
    expect(store.check(first.token)).toEqual({ ok: false, code: 'LAN_LINK_EXPIRED' });
    expect(store.check(second.token).ok).toBe(true);
    store.revoke();
    expect(store.get()).toBeNull();
    expect(store.check(second.token)).toEqual({ ok: false, code: 'LAN_LINK_EXPIRED' });
  });
});
