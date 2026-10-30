import { resolve } from 'node:path';
import { REPO } from '../support/env.js';

// A Studio stack of its own (server, frame origin, LAN listeners, Vite), on ports apart from the main E2E stack.
export const E2E_LOCAL_PORT = 4517;
export const E2E_FRAME_PORT = 4518;
export const E2E_LAN_HOST = '127.0.0.1';
export const E2E_LAN_PORT = 4519;
export const E2E_LAN_FRAME_PORT = 4520;
export const E2E_WEB_PORT = 5473;
/** Temporary STUDIO_HOME, seeded from fixtures/lan-sample when the server starts. */
export const E2E_LAN_HOME = resolve(REPO, '.e2e-lan-home');
export const E2E_LAN_SEED = resolve(REPO, 'fixtures/lan-sample');

export const E2E_LOCAL_ORIGIN = `http://127.0.0.1:${E2E_LOCAL_PORT}`;
export const E2E_WEB_ORIGIN = `http://127.0.0.1:${E2E_WEB_PORT}`;
export const E2E_LAN_ORIGIN = `http://${E2E_LAN_HOST}:${E2E_LAN_PORT}`;
export const E2E_LAN_FRAME_ORIGIN = `http://${E2E_LAN_HOST}:${E2E_LAN_FRAME_PORT}`;
