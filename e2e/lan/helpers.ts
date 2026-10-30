import { expect, request } from '@playwright/test';
import type { APIRequestContext } from '@playwright/test';
import { E2E_LOCAL_ORIGIN } from './env.js';

export const WS = 'starnest';
export const PROJECT = 'hoc-lai-o-to';
export const PROJECT_NAME = 'Học lái ô tô';
export const HOST_PATH = `/${WS}/${PROJECT}`;
export const PHONE_PATH = `/m/${WS}/${PROJECT}`;

export type LanState =
  | { enabled: false; addresses?: string[] }
  | { enabled: true; project: string; host: string; url: string; qrSvg: string; expiresAt: string; addresses?: string[] };

/** Talks to the local control endpoint /api/lan of the shared E2E server. */
export async function lanApi(): Promise<{
  get(): Promise<LanState>;
  enable(): Promise<Extract<LanState, { enabled: true }>>;
  disable(): Promise<void>;
  dispose(): Promise<void>;
}> {
  const ctx: APIRequestContext = await request.newContext({ baseURL: E2E_LOCAL_ORIGIN });
  return {
    async get() {
      const res = await ctx.get('/api/lan');
      expect(res.status()).toBe(200);
      return (await res.json()) as LanState;
    },
    async enable() {
      const res = await ctx.post('/api/lan', { data: { project: `${WS}/${PROJECT}` } });
      expect(res.status()).toBe(200);
      const body = (await res.json()) as LanState;
      expect(body.enabled).toBe(true);
      return body as Extract<LanState, { enabled: true }>;
    },
    async disable() {
      const res = await ctx.delete('/api/lan');
      expect(res.status()).toBe(200);
    },
    dispose: () => ctx.dispose(),
  };
}

/** Parses H:MM:SS into seconds. */
export function parseHms(text: string): number {
  const match = /(\d+):(\d\d):(\d\d)/.exec(text);
  if (!match) throw new Error(`Không đọc được H:MM:SS từ "${text}"`);
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}
