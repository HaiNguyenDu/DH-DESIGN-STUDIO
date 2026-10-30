import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const LAN_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_REVOKED = 20;

export type Clock = () => number;
export type LanErrorCode = 'LAN_TOKEN_INVALID' | 'LAN_LINK_EXPIRED';

export interface LanSession {
  token: string;
  workspace: string;
  project: string;
  expiresAt: number;
}

export type TokenCheck =
  | { ok: true; session: LanSession }
  | { ok: false; code: LanErrorCode };

export interface LanSessionOptions {
  now?: Clock;
  ttlMs?: number;
}

const digest = (value: string): Buffer => createHash('sha256').update(value).digest();

export const generateToken = (): string => randomBytes(24).toString('base64url');

export class LanSessionStore {
  private readonly now: Clock;
  private readonly ttlMs: number;
  private active: { session: LanSession; hash: Buffer } | null = null;
  private revoked: Buffer[] = [];

  constructor(options: LanSessionOptions = {}) {
    this.now = options.now ?? Date.now;
    this.ttlMs = options.ttlMs ?? LAN_TTL_MS;
  }

  /** Creates a new session and revokes the current one (only one session exists). */
  create(workspace: string, project: string): LanSession {
    this.revoke();
    const token = generateToken();
    const session = { token, workspace, project, expiresAt: this.now() + this.ttlMs };
    this.active = { session, hash: digest(token) };
    return session;
  }

  revoke(): void {
    if (!this.active) return;
    this.revoked.push(this.active.hash);
    if (this.revoked.length > MAX_REVOKED) this.revoked.shift();
    this.active = null;
  }

  get(): LanSession | null {
    return this.active?.session ?? null;
  }

  isExpired(session: LanSession): boolean {
    return this.now() >= session.expiresAt;
  }

  check(token: string | null | undefined): TokenCheck {
    if (!token) return { ok: false, code: 'LAN_TOKEN_INVALID' };
    const hash = digest(token);
    if (this.active && timingSafeEqual(hash, this.active.hash)) {
      if (this.isExpired(this.active.session)) return { ok: false, code: 'LAN_LINK_EXPIRED' };
      return { ok: true, session: this.active.session };
    }
    let wasRevoked = false;
    for (const old of this.revoked) {
      if (timingSafeEqual(hash, old)) wasRevoked = true;
    }
    return { ok: false, code: wasRevoked ? 'LAN_LINK_EXPIRED' : 'LAN_TOKEN_INVALID' };
  }
}
