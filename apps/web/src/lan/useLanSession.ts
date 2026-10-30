import type { LanStatusResponse } from '@studio/contract';
import { useCallback, useEffect, useRef, useState } from 'react';

export type LanState = LanStatusResponse;

export type LanError = 'LAN_NO_NETWORK' | 'GENERIC';

export interface LanSession {
  state: LanState | null;
  /** Whole seconds until auto-off, null while LAN is off. */
  remaining: number | null;
  busy: boolean;
  error: LanError | null;
  /** LAN IPs the server can listen on (from GET), best first. */
  addresses: string[];
  refresh(): Promise<void>;
  /** `host` is one of `addresses`; omitted, the server picks the best one. */
  enable(host?: string): Promise<void>;
  disable(): Promise<void>;
  clearError(): void;
}

const OFF: LanState = { enabled: false };

async function request(method: 'GET' | 'POST' | 'DELETE', body?: unknown): Promise<LanState> {
  const res = await fetch('/api/lan', {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => null)) as (LanState & { code?: string }) | null;
  if (!res.ok || !data) throw new Error(data?.code ?? `HTTP_${res.status}`);
  return data;
}

const secondsLeft = (expiresAt: string): number =>
  Math.max(0, Math.ceil((Date.parse(expiresAt) - Date.now()) / 1000));

/** Formats seconds as H:MM:SS. */
export const formatHms = (total: number): string => {
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

/** Formats seconds as H:MM. */
export const formatHm = (total: number): string => formatHms(total).slice(0, -3);

/** LAN session of the local Studio server: GET/POST/DELETE /api/lan plus a per-second countdown. */
export function useLanSession(workspace: string, project: string): LanSession {
  const [state, setState] = useState<LanState | null>(null);
  const [, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<LanError | null>(null);
  const [addresses, setAddresses] = useState<string[]>([]);
  const seq = useRef(0);

  // Only the latest request may update the state; `busy` covers enable/disable only.
  const apply = useCallback(
    async (run: () => Promise<LanState>, mutation: boolean, onError?: (code: string) => void) => {
      const id = ++seq.current;
      setBusy(mutation);
      try {
        const next = await run();
        if (id === seq.current) {
          setState(next);
          if (next.addresses) setAddresses(next.addresses);
        }
      } catch (e) {
        if (id === seq.current) onError?.((e as Error).message);
      } finally {
        if (id === seq.current) setBusy(false);
      }
    },
    [],
  );

  const refresh = useCallback(() => apply(() => request('GET'), false), [apply]);

  const enable = useCallback((host?: string) => {
    setError(null);
    return apply(
      () => request('POST', { project: `${workspace}/${project}`, host }),
      true,
      (code) => setError(code === 'LAN_NO_NETWORK' ? 'LAN_NO_NETWORK' : 'GENERIC'),
    );
  }, [apply, workspace, project]);

  const disable = useCallback(() => {
    setError(null);
    return apply(() => request('DELETE'), true);
  }, [apply]);

  const clearError = useCallback(() => setError(null), []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const expiresAt = state?.enabled ? state.expiresAt : null;
  useEffect(() => {
    if (!expiresAt) return;
    const timer = setInterval(() => {
      // Re-render every second; `remaining` is read from the clock below.
      setTick((n) => n + 1);
      if (secondsLeft(expiresAt) === 0) {
        // The server turns LAN off at the same moment; reflect it without waiting for a refresh.
        setState(OFF);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [expiresAt]);
  const remaining = expiresAt ? secondsLeft(expiresAt) : null;

  return { state, remaining, busy, error, addresses, refresh, enable, disable, clearError };
}
