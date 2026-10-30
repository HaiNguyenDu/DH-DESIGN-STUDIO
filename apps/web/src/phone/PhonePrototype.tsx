import { ArrowLeft, ClockAlert, Link2Off, Moon, RotateCcw, Sun } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { vi } from '../i18n/vi';
import { canGoBack, currentFrame, popFrame, pushFrame, startHistory } from '../prototype/navigation';
import type { NavHistory } from '../prototype/navigation';
import './phone.css';

const t = vi.phone;

/** Frame width the prototype is designed for; other widths are scaled to fit. */
const FRAME_WIDTH = 412;
/** Control bar (56) plus bottom safe area (24). */
const CHROME_HEIGHT = 56 + 24;
const CHECK_INTERVAL_MS = 30_000;
const TOAST_MS = 2400;
const SLIDE_MS = 240;
/** Message protocol version of the frame navigation script (server lan-frames.ts NAV_VERSION). */
const NAV_VERSION = 1;

interface PrototypeData {
  project: { workspace: string; slug: string; name: string };
  startFrame: string | null;
  frames: { id: string; name: string }[];
  expiresAt: string;
  frameBase: string;
}

type Theme = 'light' | 'dark';

type View =
  | { kind: 'loading' }
  | { kind: 'ready'; data: PrototypeData }
  | { kind: 'expired' }
  | { kind: 'invalid' };

type FetchResult = { ok: true; data: PrototypeData } | { ok: false; code: string };

async function fetchPrototype(token: string): Promise<FetchResult> {
  try {
    const res = await fetch(`/api/lan/prototype?token=${encodeURIComponent(token)}`, { cache: 'no-store' });
    const body = (await res.json().catch(() => null)) as (PrototypeData & { code?: string }) | null;
    if (res.ok && body) return { ok: true, data: body };
    return { ok: false, code: body?.code ?? `HTTP_${res.status}` };
  } catch {
    return { ok: false, code: 'NETWORK' };
  }
}

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const viewportSize = () => ({ width: window.innerWidth, height: window.innerHeight });

interface PhonePrototypeProps {
  workspace: string;
  project: string;
  token: string;
}

/** Read-only prototype for phones opened from the LAN link /p/<ws>/<project>?token=. */
export function PhonePrototype({ workspace, project, token }: PhonePrototypeProps) {
  const [view, setView] = useState<View>({ kind: 'loading' });

  const load = useCallback(async () => {
    setView({ kind: 'loading' });
    const result = await fetchPrototype(token);
    if (result.ok) {
      const { project: p } = result.data;
      // A token for another project is as wrong as a bad token.
      setView(
        p.workspace === workspace && p.slug === project
          ? { kind: 'ready', data: result.data }
          : { kind: 'invalid' },
      );
    } else {
      setView({ kind: result.code === 'LAN_TOKEN_INVALID' ? 'invalid' : 'expired' });
    }
  }, [token, workspace, project]);

  useEffect(() => {
    void load();
  }, [load]);

  // Session checks once valid: any failure (expired, revoked, network) ends the session.
  const check = useCallback(async () => {
    const result = await fetchPrototype(token);
    setView((prev) => {
      if (prev.kind !== 'ready') return prev;
      if (!result.ok) return { kind: 'expired' };
      return { kind: 'ready', data: { ...prev.data, expiresAt: result.data.expiresAt } };
    });
  }, [token]);

  const ready = view.kind === 'ready';
  const expiresAt = ready ? view.data.expiresAt : null;

  useEffect(() => {
    if (!ready) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check();
    };
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(() => void check(), CHECK_INTERVAL_MS);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    };
  }, [ready, check]);

  useEffect(() => {
    if (!expiresAt) return;
    const timer = setTimeout(
      () => setView((prev) => (prev.kind === 'ready' ? { kind: 'expired' } : prev)),
      Math.max(0, Date.parse(expiresAt) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [expiresAt]);

  return (
    <main className="phone-page" aria-busy={view.kind === 'loading' || undefined}>
      {view.kind === 'loading' && (
        <div className="mstate">
          <span className="sr-only">{t.loading}</span>
        </div>
      )}
      {view.kind === 'ready' && <PrototypeViewer data={view.data} onNavigate={check} />}
      {view.kind === 'expired' && (
        <StateScreen
          icon={<ClockAlert className="icon" aria-hidden />}
          title={t.expiredTitle}
          text={t.expiredText}
          steps={t.expiredSteps}
          code="LAN_LINK_EXPIRED"
          onRetry={load}
        />
      )}
      {view.kind === 'invalid' && (
        <StateScreen
          icon={<Link2Off className="icon" aria-hidden />}
          title={t.invalidTitle}
          text={t.invalidText}
          steps={t.invalidSteps}
          code="LAN_TOKEN_INVALID"
          onRetry={load}
        />
      )}
      <div className="safe" aria-hidden>
        <i />
      </div>
    </main>
  );
}

interface PrototypeViewerProps {
  data: PrototypeData;
  onNavigate(): void;
}

function PrototypeViewer({ data, onNavigate }: PrototypeViewerProps) {
  const start = data.startFrame ?? '';
  const [history, setHistory] = useState<NavHistory>(() => startHistory(start));
  const [theme, setTheme] = useState<Theme>('light');
  const [toast, setToast] = useState<{ text: string; id: number } | null>(null);
  const [viewport, setViewport] = useState(viewportSize);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const slideRef = useRef<HTMLDivElement>(null);
  // Direction of the pending screen change: 1 forward, -1 back, 0 none.
  const direction = useRef(0);

  const frameOrigin = new URL(data.frameBase).origin;
  const current = currentFrame(history);
  const frame = data.frames.find((f) => f.id === current);

  useEffect(() => {
    const onResize = () => setViewport(viewportSize());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const sendTheme = useCallback(
    (value: Theme) => {
      iframeRef.current?.contentWindow?.postMessage({ version: NAV_VERSION, type: 'theme', value }, frameOrigin);
    },
    [frameOrigin],
  );

  const change = useCallback(
    (next: (h: NavHistory) => NavHistory, dir: number) => {
      const updated = next(history);
      if (currentFrame(updated) !== currentFrame(history)) {
        direction.current = dir;
        // Hide the old screen until the new one has loaded, then slide it in.
        if (!prefersReducedMotion() && slideRef.current) slideRef.current.style.opacity = '0';
      }
      setHistory(updated);
      onNavigate();
    },
    [history, onNavigate],
  );

  const goBack = useCallback(() => change(popFrame, -1), [change]);
  const goHome = useCallback(() => change(() => startHistory(start), -1), [change, start]);

  const navigate = useCallback(
    (target: string) => {
      if (target === 'back') return goBack();
      if (!data.frames.some((f) => f.id === target)) {
        setToast({ text: t.missingTarget(target), id: Date.now() });
        return;
      }
      change((h) => pushFrame(h, target), 1);
    },
    [data.frames, change, goBack],
  );

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== frameOrigin || e.source !== iframeRef.current?.contentWindow) return;
      const msg = e.data as { version?: unknown; type?: unknown; target?: unknown } | null;
      if (!msg || msg.version !== NAV_VERSION || msg.type !== 'nav' || typeof msg.target !== 'string') return;
      navigate(msg.target);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [frameOrigin, navigate]);

  const onFrameLoad = () => {
    sendTheme(theme);
    const el = slideRef.current;
    const dir = direction.current;
    direction.current = 0;
    if (!el) return;
    el.style.opacity = '';
    if (dir !== 0 && !prefersReducedMotion()) {
      el.animate(
        [
          { opacity: 0, transform: `translateX(${dir * 24}px)` },
          { opacity: 1, transform: 'none' },
        ],
        { duration: SLIDE_MS, easing: 'cubic-bezier(.2,0,0,1)' },
      );
    }
  };

  const pickTheme = (value: Theme) => {
    setTheme(value);
    sendTheme(value);
  };

  const onThemeKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const next: Theme = theme === 'light' ? 'dark' : 'light';
    pickTheme(next);
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-theme-value="${next}"]`)?.focus();
  };

  const scale = viewport.width / FRAME_WIDTH;
  const frameHeight = Math.max(0, viewport.height - CHROME_HEIGHT) / scale;

  return (
    <>
      <div className="phone__screen" aria-label={t.appLabel(data.project.name)} role="region">
        <div className="phone__scale" style={scale === 1 ? undefined : { transform: `scale(${scale})` }}>
          <div ref={slideRef}>
            {frame && (
              <iframe
                ref={iframeRef}
                className="phone__frame"
                src={`${data.frameBase}screens/${encodeURIComponent(frame.id)}/index.html`}
                title={t.frameTitle(frame.id, frame.name)}
                sandbox="allow-scripts allow-same-origin"
                width={FRAME_WIDTH}
                height={frameHeight}
                onLoad={onFrameLoad}
              />
            )}
          </div>
        </div>
        {toast && (
          <div className="toast phone-toast" role="status" key={toast.id}>
            <span className="toast__body">{toast.text}</span>
          </div>
        )}
      </div>
      <div className="mbar" role="toolbar" aria-label={t.controls}>
        <button
          className="btn btn--ghost btn--icon btn--touch"
          type="button"
          aria-label={t.back}
          disabled={!canGoBack(history)}
          onClick={goBack}
        >
          <ArrowLeft className="icon" aria-hidden />
        </button>
        <button className="btn btn--ghost btn--icon btn--touch" type="button" aria-label={t.home} onClick={goHome}>
          <RotateCcw className="icon" aria-hidden />
        </button>
        <span className="mbar__title" aria-live="polite">
          <span className="mono" data-testid="frame-code">
            {current}
          </span>
          <span className="mbar__name" data-testid="frame-name">
            {frame?.name}
          </span>
        </span>
        <div className="seg seg--thumb seg--n2" role="radiogroup" aria-label={t.theme} onKeyDown={onThemeKey}>
          {(['light', 'dark'] as const).map((value) => (
            <button
              key={value}
              className="seg__item"
              type="button"
              role="radio"
              aria-checked={theme === value}
              aria-label={value === 'light' ? t.light : t.dark}
              tabIndex={theme === value ? 0 : -1}
              data-theme-value={value}
              onClick={() => pickTheme(value)}
            >
              {value === 'light' ? <Sun className="icon" aria-hidden /> : <Moon className="icon" aria-hidden />}
            </button>
          ))}
          <span className="seg__thumb" aria-hidden />
        </div>
      </div>
    </>
  );
}

interface StateScreenProps {
  icon: ReactNode;
  title: string;
  text: string;
  steps: readonly string[];
  code: string;
  onRetry(): void;
}

function StateScreen({ icon, title, text, steps, code, onRetry }: StateScreenProps) {
  return (
    <div className="mstate" role="alert">
      <div className="mstate__main">
        <span className="mstate__icon">{icon}</span>
        <h1 className="mstate__title">{title}</h1>
        <p className="mstate__text">{text}</p>
        <ol className="steps">
          {steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <span className="codechip mono">{code}</span>
      </div>
      <div className="mstate__actions">
        <button className="btn btn--primary btn--touch" type="button" onClick={onRetry}>
          {t.retry}
        </button>
      </div>
    </div>
  );
}
