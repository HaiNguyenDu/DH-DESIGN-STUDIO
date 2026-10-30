import 'reflect-metadata';
import { realpathSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import type { LogLevel } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { WsAdapter } from '@nestjs/platform-ws';
import { createStudioCore, removeServerInfo, resolveStudioHome, writeServerInfo, type StudioCore, type StudioCoreOptions } from '@studio/core';
import { AppModule } from './app.module.js';
import { StudioErrorFilter } from './common/errors.js';
import { createRequestGuard } from './common/security.js';
import type { PortRef } from './common/tokens.js';
import { configureFrameApp } from './frame-origin/configure.js';
import { FrameAppModule } from './frame-origin/frame-app.module.js';

export const DEFAULT_APP_PORT = 4317;
export const DEFAULT_FRAME_PORT = 4318;
const HOST = '127.0.0.1';

export interface StartOptions {
  /** Mặc định `$STUDIO_HOME` hoặc `~/DesignStudio`. */
  home?: string;
  /** Cổng app; 0 là cổng ngẫu nhiên. */
  port?: number;
  framePort?: number;
  /** Tuỳ chọn cho lõi, ví dụ renderer giả trong test. */
  core?: Partial<StudioCoreOptions>;
  logger?: LogLevel[] | false;
}

export interface RunningServer {
  core: StudioCore;
  app: NestFastifyApplication;
  frameApp: NestFastifyApplication;
  port: number;
  framePort: number;
  /** Tắt theo thứ tự xoá server.json, frameApp, app, lõi (đóng Chromium). Gọi nhiều lần vẫn an toàn. */
  stop(): Promise<void>;
}

const portOf = (app: NestFastifyApplication) => (app.getHttpServer().address() as AddressInfo).port;

/** Tạo lõi ngoài Nest, rồi hai app Nest (4317 và 4318) dùng chung lõi qua `useValue`, cả hai nghe trên 127.0.0.1. Khi đã nghe thì ghi `server.json`, tắt thì xoá. */
export async function startServer(options: StartOptions = {}): Promise<RunningServer> {
  const home = options.home ?? resolveStudioHome();
  const core = await createStudioCore({ home, ...options.core });
  let app: NestFastifyApplication | undefined;
  let frameApp: NestFastifyApplication | undefined;

  let infoWritten = false;
  const stop = async () => {
    if (infoWritten) await removeServerInfo(home).catch(() => undefined);
    await frameApp?.close();
    await app?.close();
    await core.stop();
  };

  try {
    await core.start();
    const nestOptions = { logger: options.logger ?? (['error', 'warn'] as LogLevel[]), abortOnError: false };
    const appPort: PortRef = { port: options.port ?? DEFAULT_APP_PORT };
    const framePort: PortRef = { port: options.framePort ?? DEFAULT_FRAME_PORT };

    app = await NestFactory.create<NestFastifyApplication>(AppModule.register(core, appPort), new FastifyAdapter(), nestOptions);
    app.getHttpAdapter().getInstance().addHook('onRequest', createRequestGuard(appPort));
    app.useGlobalFilters(new StudioErrorFilter());
    app.useWebSocketAdapter(new WsAdapter(app));

    frameApp = await NestFactory.create<NestFastifyApplication>(FrameAppModule.register(core, framePort), new FastifyAdapter(), nestOptions);
    await configureFrameApp(frameApp, core, framePort);

    await app.listen(appPort.port, HOST);
    appPort.port = portOf(app);
    await frameApp.listen(framePort.port, HOST);
    framePort.port = portOf(frameApp);
    // Ghi sau cùng, khi cả hai cổng đã nghe: CLI thấy file là gọi REST được ngay.
    await writeServerInfo(home, { pid: process.pid, port: appPort.port, framePort: framePort.port, startedAt: new Date().toISOString() });
    infoWritten = true;
    return { core, app, frameApp, port: appPort.port, framePort: framePort.port, stop: once(stop) };
  } catch (error) {
    await stop().catch(() => undefined);
    throw error;
  }
}

function once(fn: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | undefined;
  return () => (running ??= fn());
}

async function main(): Promise<void> {
  const server = await startServer({ logger: ['error', 'warn'] });
  console.log(`Studio: http://${HOST}:${server.port}  frame origin: http://${HOST}:${server.framePort}`);
  const shutdown = () => {
    server.stop().then(
      () => process.exit(0),
      (error: unknown) => {
        console.error(error);
        process.exit(1);
      },
    );
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

/** Chạy trực tiếp (`node dist/main.js` hay `nest start`, có thể không kèm đuôi .js) khác với được import trong test. */
const isEntrypoint = () => {
  const entry = process.argv[1];
  if (!entry) return false;
  const current = realpathSync(fileURLToPath(import.meta.url));
  return [entry, `${entry}.js`].some((candidate) => {
    try {
      return realpathSync(candidate) === current;
    } catch {
      return false;
    }
  });
};

if (isEntrypoint()) await main();
