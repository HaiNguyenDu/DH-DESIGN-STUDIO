import http from 'node:http';
import type { RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import type { LanSocketMessage, ServerEvent } from '@studio/contract';
import { RUNTIME_ROUTE } from '@studio/frame-runtime';
import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';
import { appCsp, FRAME_CSP, redactUrl } from '../common/security.js';
import { listLanAddresses, readDefaultInterface } from './lan-address.js';
import type { NetworkInterfaces } from './lan-address.js';
import { createLanHttpServer, readSessionCookie } from './lan-access.js';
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

export type LanServerErrorCode = 'LAN_NO_NETWORK' | 'LAN_HOST_INVALID';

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
  host: string;
  url: string;
}

export type LanCloseReason = 'off' | 'expired';

/** Push channel of the phone shell on the LAN app listener. */
export const LAN_EVENTS_PATH = '/api/lan/events';
/** How long `lan.closed` may take to flush before the socket is terminated anyway. */
const CLOSE_FLUSH_MS = 500;

export interface LanServerOptions {
  sessions: LanSessionStore;
  home: string;
  /** Creates the LAN app listener; `getInfo()` is readable once bound. */
  createAppListener: (getInfo: () => LanInfo) => RequestListener;
  /** Studio events; frame changes of the shared project are pushed to the phone over WS. */
  events?: (listener: (event: ServerEvent) => void) => () => void;
  host?: string;
  port: number;
  framePort: number;
  networkInterfaces?: () => NetworkInterfaces;
  /** Interface of the default route; preferred when picking the LAN IP. */
  defaultInterface?: () => string | undefined;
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
  private sockets: WebSocketServer | null = null;
  private unsubscribe: (() => void) | null = null;
  private readonly timer: LanTimer;
  private readonly log: (line: string) => void;

  constructor(private readonly options: LanServerOptions) {
    this.timer = options.timer ?? systemTimer;
    this.log = options.log ?? (() => {});
  }

  get home(): string {
    return this.options.home;
  }

  /** LAN IPs the user may pick, best first: `STUDIO_LAN_HOST` (when set), then the usable interface addresses. */
  addresses(): string[] {
    const found = listLanAddresses((this.options.networkInterfaces ?? os.networkInterfaces)(), (this.options.defaultInterface ?? readDefaultInterface)());
    return [...new Set([...(this.options.host ? [this.options.host] : []), ...found])];
  }

  /** Opens the app and frame listeners on the LAN IP (`requestedHost` or the best one) and issues a new session (revoking the old one). */
  async enable(workspace: string, project: string, requestedHost?: string): Promise<LanStatus> {
    const addresses = this.addresses();
    if (requestedHost !== undefined && !addresses.includes(requestedHost)) {
      this.log(`[lan] địa chỉ "${requestedHost}" không thuộc các IP LAN của máy`);
      throw new LanServerError('LAN_HOST_INVALID', `Địa chỉ "${requestedHost}" không thuộc các IP LAN của máy`);
    }
    const host = requestedHost ?? addresses[0];
    if (!host) throw this.fail('Không tìm thấy địa chỉ IPv4 trên mạng LAN');
    if (WILDCARD_HOSTS.has(host)) throw this.fail(`Từ chối bind địa chỉ "${host}"`);

    await this.closeSockets('off');
    await this.stopListeners();
    const { sessions, now } = this.options;
    const session = sessions.create(workspace, project);
    const sockets = new WebSocketServer({ noServer: true });

    const app = createLanHttpServer({
      host: () => this.info && `${host}:${this.info.port}`,
      csp: () =>
        appCsp(
          this.info?.frameOrigin ?? `http://${host}:${this.options.framePort}`,
          `ws://${host}:${this.info?.port ?? this.options.port}`,
        ),
      handle: this.options.createAppListener(() => this.requireInfo()),
      // Only /api/lan/prototype and the WS /api/lan/events exist on LAN; every other /api path (/api/lan control, comments...) is 404.
      isRoute: (pathname) =>
        pathname === '/api/lan/prototype' || pathname === LAN_EVENTS_PATH || !/^\/api(\/|$)/.test(pathname),
      onUpgrade: (req, socket, head) => {
        const pathname = (req.url ?? '').split(/[?#]/)[0];
        if (pathname !== LAN_EVENTS_PATH) return 404;
        const origin = req.headers.origin;
        if (origin !== undefined && this.info && origin.toLowerCase() !== this.info.appOrigin) return 403;
        if (!sessions.checkCookie(readSessionCookie(req)).ok) return 401;
        sockets.handleUpgrade(req, socket, head, (ws) => sockets.emit('connection', ws, req));
        return null;
      },
      onResponse: (req, res) =>
        res.on('finish', () =>
          this.log(`[lan:app] ${req.method} ${redactUrl(req.url ?? '')} ${res.statusCode}`),
        ),
    });
    const frame = createLanHttpServer({
      host: () => this.info && `${host}:${this.info.framePort}`,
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
      this.sockets = sockets;
      this.info = {
        host,
        port: appAddress.port,
        framePort: frameAddress.port,
        appOrigin: `http://${host}:${appAddress.port}`,
        frameOrigin: `http://${host}:${frameAddress.port}`,
      };
    } catch (error) {
      await Promise.all([close(app), close(frame)]);
      sockets.close();
      sessions.revoke();
      throw this.fail(`Không mở được listener LAN: ${String(error)}`);
    }

    const ref = `${workspace}/${project}`;
    this.unsubscribe =
      this.options.events?.((event) => {
        if (event.event === 'frame.changed' && event.data.project === ref) {
          this.broadcast({ type: 'frame.changed', frame: event.data.id, version: event.data.version });
        } else if (event.event === 'project.updated' && event.data.project === ref) {
          this.broadcast({ type: 'project.updated' });
        }
      }) ?? null;

    this.timerHandle = this.timer.setTimeout(
      () => void this.disable('expired'),
      Math.max(0, session.expiresAt - now()),
    );
    this.log(`[lan] bật cho ${workspace}/${project} tại ${this.info.appOrigin}`);
    return { session, host, url: this.urlFor(session) };
  }

  /**
   * Disables LAN: tells open phone sockets `lan.closed { reason }` and terminates them, closes listeners,
   * cancels the timer, revokes the token and cookie sessions. Safe to call repeatedly.
   */
  async disable(reason: LanCloseReason = 'off'): Promise<void> {
    const wasOn = this.options.sessions.get() !== null;
    await this.closeSockets(reason);
    await this.stopListeners();
    this.options.sessions.revoke();
    if (wasOn) this.log('[lan] đã tắt');
  }

  /** The active session; if already expired (timer not yet fired) LAN is disabled right away. */
  async status(): Promise<LanStatus | null> {
    const session = this.options.sessions.get();
    if (!session || !this.info) return null;
    if (this.options.sessions.isExpired(session)) {
      await this.disable('expired');
      return null;
    }
    return { session, host: this.info.host, url: this.urlFor(session) };
  }

  private fail(message: string): LanServerError {
    this.log(`[lan] ${message}`);
    return new LanServerError('LAN_NO_NETWORK', message);
  }

  private urlFor(session: LanSession): string {
    const info = this.requireInfo();
    const base = `${info.appOrigin}/m/${encodeURIComponent(session.workspace)}/${encodeURIComponent(session.project)}`;
    return `${base}?t=${session.token}`;
  }

  private requireInfo(): LanInfo {
    if (!this.info) throw new Error('LAN chưa bật');
    return this.info;
  }

  private broadcast(message: LanSocketMessage): void {
    const payload = JSON.stringify(message);
    for (const client of this.sockets?.clients ?? []) if (client.readyState === client.OPEN) client.send(payload);
  }

  /** Sends `lan.closed` to every phone socket, then terminates them all. */
  private async closeSockets(reason: LanCloseReason): Promise<void> {
    this.unsubscribe?.();
    this.unsubscribe = null;
    const sockets = this.sockets;
    this.sockets = null;
    if (!sockets) return;
    const payload = JSON.stringify({ type: 'lan.closed', reason } satisfies LanSocketMessage);
    const flushed = (client: WebSocket) =>
      new Promise<void>((resolve) => {
        if (client.readyState !== client.OPEN) return resolve();
        const timer = setTimeout(resolve, CLOSE_FLUSH_MS);
        client.send(payload, () => {
          clearTimeout(timer);
          resolve();
        });
      });
    await Promise.all([...sockets.clients].map(flushed));
    for (const client of sockets.clients) client.terminate();
    sockets.close();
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
