import http from 'node:http';
import type { RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import { RUNTIME_ROUTE } from '@studio/frame-runtime';
import { appCsp, FRAME_CSP, redactUrl } from '../common/security.js';
import { pickLanAddress } from './lan-address.js';
import type { NetworkInterfaces } from './lan-address.js';
import { createLanHttpServer } from './lan-access.js';
import { createFrameListener } from './lan-frames.js';
import type { Clock, LanSession, LanSessionStore } from './lan-session.js';

export interface LanTimer {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const systemTimer: LanTimer = {
  setTimeout: (fn, ms) => {
    const handle = setTimeout(fn, ms);
    handle.unref();
    return handle;
  },
  clearTimeout: (handle) => clearTimeout(handle as NodeJS.Timeout),
};

export type LanServerErrorCode = 'LAN_NO_NETWORK';

export class LanServerError extends Error {
  constructor(readonly code: LanServerErrorCode, message: string) {
    super(message);
  }
}

export interface LanInfo {
  host: string;
  port: number;
  framePort: number;
  appOrigin: string;
  frameOrigin: string;
}

export interface LanStatus {
  session: LanSession;
  url: string;
}

export interface LanServerOptions {
  sessions: LanSessionStore;
  home: string;
  /** Creates the LAN app listener; `getInfo()` is readable once bound. */
  createAppListener: (getInfo: () => LanInfo) => RequestListener;
  host?: string;
  port: number;
  framePort: number;
  networkInterfaces?: () => NetworkInterfaces;
  now: Clock;
  timer?: LanTimer;
  log?: (line: string) => void;
}

const WILDCARD_HOSTS = new Set(['', '0.0.0.0', '::', '::0', '0:0:0:0:0:0:0:0']);

function listen(server: http.Server, host: string, port: number): Promise<AddressInfo> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen({ host, port, exclusive: true }, () => {
      server.off('error', reject);
      resolve(server.address() as AddressInfo);
    });
  });
}

function close(server: http.Server | null): Promise<void> {
  if (!server) return Promise.resolve();
  return new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
}

export class LanServer {
  private app: http.Server | null = null;
  private frame: http.Server | null = null;
  private info: LanInfo | null = null;
  private timerHandle: unknown = null;
  private readonly timer: LanTimer;
  private readonly log: (line: string) => void;

  constructor(private readonly options: LanServerOptions) {
    this.timer = options.timer ?? systemTimer;
    this.log = options.log ?? (() => {});
  }

  get home(): string {
    return this.options.home;
  }

  /** Opens the app and frame listeners on lanHost and issues a new session (revoking the old one). */
  async enable(workspace: string, project: string): Promise<LanStatus> {
    const host =
      this.options.host ?? pickLanAddress((this.options.networkInterfaces ?? os.networkInterfaces)());
    if (!host) throw this.fail('Không tìm thấy địa chỉ IPv4 trên mạng LAN');
    if (WILDCARD_HOSTS.has(host)) throw this.fail(`Từ chối bind địa chỉ "${host}"`);

    await this.stopListeners();
    const { sessions, now } = this.options;
    const session = sessions.create(workspace, project);

    const app = createLanHttpServer({
      csp: () => appCsp(this.info?.frameOrigin ?? `http://${host}:${this.options.framePort}`),
      handle: this.options.createAppListener(() => this.requireInfo()),
      // Only /api/lan/prototype exists on LAN; every other /api path (/api/lan control, comments...) is 404.
      isRoute: (pathname) => pathname === '/api/lan/prototype' || !/^\/api(\/|$)/.test(pathname),
      onResponse: (req, res) =>
        res.on('finish', () =>
          this.log(`[lan:app] ${req.method} ${redactUrl(req.url ?? '')} ${res.statusCode}`),
        ),
    });
    const frame = createLanHttpServer({
      csp: () => FRAME_CSP,
      handle: createFrameListener({ home: this.options.home, sessions }),
      isRoute: (pathname) => pathname === RUNTIME_ROUTE || pathname.startsWith('/__lan/'),
      onResponse: (req, res) =>
        res.on('finish', () =>
          this.log(`[lan:frame] ${req.method} ${redactUrl(req.url ?? '')} ${res.statusCode}`),
        ),
    });
    try {
      const appAddress = await listen(app, host, this.options.port);
      const frameAddress = await listen(frame, host, this.options.framePort);
      this.app = app;
      this.frame = frame;
      this.info = {
        host,
        port: appAddress.port,
        framePort: frameAddress.port,
        appOrigin: `http://${host}:${appAddress.port}`,
        frameOrigin: `http://${host}:${frameAddress.port}`,
      };
    } catch (error) {
      await Promise.all([close(app), close(frame)]);
      sessions.revoke();
      throw this.fail(`Không mở được listener LAN: ${String(error)}`);
    }

    this.timerHandle = this.timer.setTimeout(
      () => void this.disable(),
      Math.max(0, session.expiresAt - now()),
    );
    this.log(`[lan] bật cho ${workspace}/${project} tại ${this.info.appOrigin}`);
    return { session, url: this.urlFor(session) };
  }

  /** Disables LAN: closes listeners, cancels the timer, revokes the token. Safe to call repeatedly. */
  async disable(): Promise<void> {
    const wasOn = this.options.sessions.get() !== null;
    await this.stopListeners();
    this.options.sessions.revoke();
    if (wasOn) this.log('[lan] đã tắt');
  }

  /** The active session; if already expired (timer not yet fired) LAN is disabled right away. */
  async status(): Promise<LanStatus | null> {
    const session = this.options.sessions.get();
    if (!session || !this.info) return null;
    if (this.options.sessions.isExpired(session)) {
      await this.disable();
      return null;
    }
    return { session, url: this.urlFor(session) };
  }

  private fail(message: string): LanServerError {
    this.log(`[lan] ${message}`);
    return new LanServerError('LAN_NO_NETWORK', message);
  }

  private urlFor(session: LanSession): string {
    const info = this.requireInfo();
    const base = `${info.appOrigin}/p/${encodeURIComponent(session.workspace)}/${encodeURIComponent(session.project)}`;
    return `${base}?token=${session.token}`;
  }

  private requireInfo(): LanInfo {
    if (!this.info) throw new Error('LAN chưa bật');
    return this.info;
  }

  private async stopListeners(): Promise<void> {
    if (this.timerHandle !== null) this.timer.clearTimeout(this.timerHandle);
    this.timerHandle = null;
    const servers = [this.app, this.frame];
    this.app = null;
    this.frame = null;
    this.info = null;
    await Promise.all(servers.map(close));
  }
}
