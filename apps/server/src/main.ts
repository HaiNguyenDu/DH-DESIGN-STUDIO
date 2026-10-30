import os from 'node:os';
import path from 'node:path';
import { createAppServer, DEFAULT_APP_PORT, DEFAULT_FRAME_PORT } from './app-server';

const port = (name: string, fallback: number): number => {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0 || value > 65535) throw new Error(`${name} không hợp lệ: ${raw}`);
  return value;
};

const server = createAppServer({
  home: process.env.STUDIO_HOME || path.join(os.homedir(), '.design-studio'),
  localPort: port('STUDIO_PORT', DEFAULT_APP_PORT),
  lanHost: process.env.STUDIO_LAN_HOST || undefined,
  lanPort: port('STUDIO_LAN_PORT', DEFAULT_APP_PORT),
  lanFramePort: port('STUDIO_LAN_FRAME_PORT', DEFAULT_FRAME_PORT),
  log: (line) => console.log(line),
});

await server.start();

const shutdown = () => {
  void server.close().then(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
