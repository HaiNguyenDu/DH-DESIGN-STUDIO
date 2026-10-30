import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import {
  acceptAppMessage,
  acceptRuntimeMessage,
  appMessage,
  APP_SOURCE,
  RUNTIME_PROTOCOL_VERSION,
  RUNTIME_SOURCE,
} from './runtime-messages.js';
import type { MessageEventLike, RuntimeMessageSource } from './runtime-messages.js';

const ORIGIN = 'http://127.0.0.1:4318';
const iframeWindow = { name: 'iframe' };
const otherWindow = { name: 'other iframe' };
const from: RuntimeMessageSource = { origin: ORIGIN, contentWindow: iframeWindow };

const ready = { source: RUNTIME_SOURCE, version: RUNTIME_PROTOCOL_VERSION, type: 'ready', frame: 'S07', mode: 'canvas' };
const event = (patch: Partial<MessageEventLike> = {}): MessageEventLike => ({ origin: ORIGIN, source: iframeWindow, data: ready, ...patch });

describe('AC8: acceptRuntimeMessage', () => {
  it('nhận tin đúng origin, source, contentWindow và version', () => {
    expect(acceptRuntimeMessage(event(), from)).toEqual(ready);
  });

  it('nhận đủ 13 loại tin runtime → app', () => {
    for (const type of ['ready', 'error', 'hover', 'select', 'inspect', 'anchor-hit', 'anchors-resolved', 'nav', 'dead-click', 'hotspots', 'wheel', 'gesture', 'key']) {
      expect(acceptRuntimeMessage(event({ data: { ...ready, type } }), from), type).not.toBeNull();
    }
  });

  it('bỏ tin sai event.origin', () => {
    expect(acceptRuntimeMessage(event({ origin: 'http://127.0.0.1:4317' }), from)).toBeNull();
    expect(acceptRuntimeMessage(event({ origin: 'null' }), from)).toBeNull();
  });

  it('bỏ tin không phải từ contentWindow của iframe này', () => {
    expect(acceptRuntimeMessage(event({ source: otherWindow }), from)).toBeNull();
    expect(acceptRuntimeMessage(event({ source: null }), from)).toBeNull();
  });

  it('iframe đã gỡ (contentWindow null) thì bỏ mọi tin, kể cả source null', () => {
    expect(acceptRuntimeMessage(event({ source: null }), { origin: ORIGIN, contentWindow: null })).toBeNull();
  });

  it('bỏ tin sai data.source', () => {
    expect(acceptRuntimeMessage(event({ data: { ...ready, source: 'studio-app' } }), from)).toBeNull();
    expect(acceptRuntimeMessage(event({ data: { ...ready, source: undefined } }), from)).toBeNull();
  });

  it('bỏ tin khác version', () => {
    expect(acceptRuntimeMessage(event({ data: { ...ready, version: RUNTIME_PROTOCOL_VERSION + 1 } }), from)).toBeNull();
    expect(acceptRuntimeMessage(event({ data: { ...ready, version: String(RUNTIME_PROTOCOL_VERSION) } }), from)).toBeNull();
    expect(acceptRuntimeMessage(event({ data: { ...ready, version: undefined } }), from)).toBeNull();
  });

  it('bỏ tin không rõ type, hoặc data không phải object', () => {
    expect(acceptRuntimeMessage(event({ data: { ...ready, type: 'set-theme' } }), from)).toBeNull();
    expect(acceptRuntimeMessage(event({ data: { ...ready, type: undefined } }), from)).toBeNull();
    for (const data of [null, undefined, 'ready', 42, []]) expect(acceptRuntimeMessage(event({ data }), from)).toBeNull();
  });
});

describe('AC8: acceptAppMessage (phía runtime)', () => {
  const parent = { name: 'parent' };
  const APP_ORIGIN = 'http://127.0.0.1:4317';
  const theme = appMessage('set-theme', { theme: 'dark' });

  it('appMessage dựng đúng phong bì và được nhận lại', () => {
    expect(theme).toEqual({ source: APP_SOURCE, version: RUNTIME_PROTOCOL_VERSION, type: 'set-theme', theme: 'dark' });
    expect(acceptAppMessage({ origin: APP_ORIGIN, source: parent, data: theme }, parent, APP_ORIGIN)).toEqual(theme);
  });

  it('nhận set-mode prototype', () => {
    const message = appMessage('set-mode', { mode: 'prototype' });
    expect(acceptAppMessage({ origin: APP_ORIGIN, source: parent, data: message }, parent, APP_ORIGIN)).toEqual(message);
  });

  it('set-mode prototype mang theo màu accent của Studio', () => {
    const message = appMessage('set-mode', { mode: 'prototype', accent: '#2F6BFF' });
    expect(message).toEqual({ source: APP_SOURCE, version: RUNTIME_PROTOCOL_VERSION, type: 'set-mode', mode: 'prototype', accent: '#2F6BFF' });
    expect(acceptAppMessage({ origin: APP_ORIGIN, source: parent, data: message }, parent, APP_ORIGIN)).toEqual(message);
  });

  it('bỏ tin sai origin, sai cửa sổ, sai source, khác version, type lạ', () => {
    const accept = (patch: Partial<MessageEventLike>) => acceptAppMessage({ origin: APP_ORIGIN, source: parent, data: theme, ...patch }, parent, APP_ORIGIN);
    expect(accept({ origin: ORIGIN })).toBeNull();
    expect(accept({ source: iframeWindow })).toBeNull();
    expect(accept({ data: { ...theme, source: RUNTIME_SOURCE } })).toBeNull();
    expect(accept({ data: { ...theme, version: 99 } })).toBeNull();
    expect(accept({ data: { ...theme, type: 'ready' } })).toBeNull();
  });
});

describe('AC8: runtime-messages.ts không kéo zod vào bundle runtime', () => {
  it('chỉ import kiểu từ anchor.js, không import zod', async () => {
    const source = await readFile(new URL('./runtime-messages.ts', import.meta.url), 'utf8');
    const imports = [...source.matchAll(/^\s*import\b.*$/gm)].map((match) => match[0].trim());
    expect(imports).toEqual(["import type { Anchor, AnchorRect } from './anchor.js';"]);
  });
});
