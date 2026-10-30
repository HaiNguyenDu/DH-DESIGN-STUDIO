import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { appMessage, type Hotspot, type RuntimeMessage } from '@studio/contract/runtime-messages';
import { frameUrl } from '../canvas/frame-origin.js';
import { fullLabel, type FrameInfo } from '../canvas/frame-info.js';
import { useRuntimeMessages } from '../canvas/useRuntimeMessages.js';
import { vi } from '../i18n/vi.js';
import { Icon } from '../shell/Icon.js';
import type { DeviceId } from '../util/devices.js';
import {
  BACK_TARGET,
  fitScale,
  historyReducer,
  prototypeKeyAction,
  resolveNav,
  type KeyLike,
  type NavDirection,
  type NavRequest,
  type NavTransition,
} from './navigation.js';

/** Viền gợi ý hiện 400 ms (bằng `--dur-flash`; token về 0 khi reduced-motion mà viền tĩnh vẫn phải hiện đủ 400 ms). */
const HINT_MS = 400;
const TOAST_MS = 4000;
/** Iframe đã nạp mà runtime chưa báo `ready` thì vẫn hiện màn sau chừng này. */
const REVEAL_FALLBACK_MS = 1500;

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Thời lượng của một token motion (`--dur-slide`), tính bằng ms. */
const tokenMs = (name: string): number => {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const duration = Number.parseFloat(value);
  if (!Number.isFinite(duration)) return 0;
  return value.endsWith('ms') ? duration : value.endsWith('s') ? duration * 1000 : 0;
};

type Phase = 'pending' | 'entering' | 'leaving' | 'current';

/** Một màn đang dựng trong khung thiết bị. Màn mới ở `pending` (ẩn) tới khi runtime báo `ready`, rồi mới chuyển cảnh. */
interface Layer {
  key: number;
  frameId: string;
  phase: Phase;
  kind: NavTransition;
  direction: NavDirection;
}

interface Toast {
  id: number;
  code: string;
  node: string;
}

interface ScreenProps {
  layer: Layer;
  frame: FrameInfo;
  src: string;
  scale: number;
  origin: string;
  top: boolean;
  onMessage: (key: number, message: RuntimeMessage) => void;
  onReveal: (key: number) => void;
}

/** Iframe của một màn; chỉ nhận tin của chính iframe này (origin, contentWindow, version qua `useRuntimeMessages`). */
function ProtoScreen({ layer, frame, src, scale, origin, top, onMessage, onReveal }: ScreenProps) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const fallback = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(fallback.current), []);

  useRuntimeMessages(ref, origin, (message) => {
    if (message.type === 'ready') {
      setReady(true);
      ref.current?.contentWindow?.postMessage(appMessage('set-mode', { mode: 'prototype' }), origin);
    }
    onMessage(layer.key, message);
  });

  return (
    <div
      className="proto__screen"
      data-testid="proto-screen"
      data-frame={frame.id}
      data-phase={layer.phase}
      data-kind={layer.kind}
      data-dir={layer.direction}
      data-ready={ready}
      data-top={top || undefined}
    >
      <iframe
        ref={ref}
        src={src}
        title={fullLabel(frame)}
        sandbox="allow-scripts allow-same-origin"
        tabIndex={-1}
        style={{ width: frame.width, height: frame.height, transform: `scale(${scale})` }}
        onLoad={() => {
          clearTimeout(fallback.current);
          fallback.current = setTimeout(() => onReveal(layer.key), REVEAL_FALLBACK_MS);
        }}
      />
    </div>
  );
}

const boxStyle = (hotspot: Hotspot, scale: number): CSSProperties =>
  ({
    '--x': `${hotspot.rect.x * scale}px`,
    '--y': `${hotspot.rect.y * scale}px`,
    '--w': `${hotspot.rect.width * scale}px`,
    '--h': `${hotspot.rect.height * scale}px`,
    '--r': `${hotspot.radius * scale + 2}px`,
  }) as CSSProperties;

export interface PrototypeOverlayProps {
  workspace: string;
  project: string;
  origin: string;
  appTheme: string;
  /** Mọi frame của project (cả hai page), theo thứ tự đọc. */
  frames: readonly FrameInfo[];
  liveVersions: Readonly<Record<string, string>>;
  /** Màn bắt đầu của phiên. */
  start: string;
  onClose: () => void;
  onOpenOnCanvas: (id: string) => void;
}

/** Lớp phủ Prototype toàn cửa sổ (docs/02 mục 8): khung thiết bị chứa frame thật, điều hướng theo `data-nav`, lịch sử, chuyển cảnh. */
export function PrototypeOverlay({ workspace, project, origin, appTheme, frames, liveVersions, start, onClose, onOpenOnCanvas }: PrototypeOverlayProps) {
  const dialog = useRef<HTMLDivElement>(null);
  const frameMap = useMemo(() => new Map(frames.map((frame) => [frame.id, frame])), [frames]);
  const frameIds = useMemo(() => new Set(frameMap.keys()), [frameMap]);

  const [history, setHistory] = useState<readonly string[]>([start]);
  const historyRef = useRef(history);
  /** `data-nav-transition` của từng bước đi tới (song song với `history` từ mục thứ hai), để lùi thì chuyển cảnh ngược lại. */
  const transitions = useRef<NavTransition[]>([]);
  const keyCounter = useRef(1);
  const [layers, setLayers] = useState<Layer[]>([{ key: 1, frameId: start, phase: 'current', kind: 'none', direction: 'forward' }]);
  const [hotspots, setHotspots] = useState<Readonly<Record<number, Hotspot[]>>>({});
  const [hint, setHint] = useState<{ id: number; hotspots: Hotspot[] } | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [viewport, setViewport] = useState({ width: window.innerWidth, height: window.innerHeight });
  const hintTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const counter = useRef(0);

  const latest = useRef({ layers, onClose, onOpenOnCanvas });
  latest.current = { layers, onClose, onOpenOnCanvas };

  const currentId = history[history.length - 1]!;
  const currentFrame = frameMap.get(currentId);
  const title = currentFrame ? fullLabel(currentFrame) : currentId;
  const scale = fitScale(viewport, (currentFrame?.device ?? '') as DeviceId);

  useEffect(() => {
    const onResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  useEffect(
    () => () => {
      clearTimeout(hintTimer.current);
      clearTimeout(toastTimer.current);
    },
    [],
  );
  useEffect(() => dialog.current?.focus({ preventScroll: true }), []);

  // Màn đang chuyển cảnh xong thì thành màn hiện tại, màn cũ được gỡ.
  const enteringKey = layers.find((layer) => layer.phase === 'entering')?.key;
  useEffect(() => {
    if (enteringKey === undefined) return;
    const timer = setTimeout(() => setLayers((list) => list.filter((layer) => layer.phase === 'entering').map((layer) => ({ ...layer, phase: 'current' as const }))), tokenMs('--dur-slide'));
    return () => clearTimeout(timer);
  }, [enteringKey]);

  /** Dựng màn đích ở trạng thái chờ; màn đang xem (hoặc đang vào) giữ nguyên tới khi màn mới sẵn sàng. */
  const show = useCallback((frameId: string, kind: NavTransition, direction: NavDirection) => {
    const key = ++keyCounter.current;
    setLayers((list) => {
      const shown = [...list].reverse().find((layer) => layer.phase === 'current' || layer.phase === 'entering');
      return [...(shown ? [{ ...shown, phase: 'current' as const }] : []), { key, frameId, phase: 'pending' as const, kind, direction }];
    });
  }, []);

  const reveal = useCallback((key: number) => {
    setLayers((list) => {
      const target = list.find((layer) => layer.key === key);
      if (!target || target.phase !== 'pending') return list;
      if (target.kind === 'none' || reducedMotion()) return [{ ...target, phase: 'current' }];
      return [...list.filter((layer) => layer !== target).map((layer) => ({ ...layer, phase: 'leaving' as const })), { ...target, phase: 'entering' }];
    });
  }, []);

  const flashHints = useCallback((list: Hotspot[]) => {
    clearTimeout(hintTimer.current);
    setHint({ id: ++counter.current, hotspots: list });
    hintTimer.current = setTimeout(() => setHint(null), HINT_MS);
  }, []);

  const hideToast = useCallback(() => {
    clearTimeout(toastTimer.current);
    setToast(null);
  }, []);

  const applyHistory = useCallback((action: Parameters<typeof historyReducer>[1]) => {
    historyRef.current = historyReducer(historyRef.current, action);
    setHistory(historyRef.current);
  }, []);

  /** Giữ focus trong lớp phủ khi vùng bấm đang focus bị thay bằng vùng của màn mới. */
  const refocus = useCallback(() => {
    if (document.activeElement?.classList.contains('proto__hot-btn')) dialog.current?.focus({ preventScroll: true });
  }, []);

  // Mọi cách điều hướng (bấm, Tab + Enter, ←, nút Lùi) đi qua đây: toast ẩn ngay, rồi `resolveNav` quyết định.
  const activate = useCallback(
    (request: NavRequest & { node?: string }) => {
      hideToast();
      const result = resolveNav(request, historyRef.current, frameIds);
      if (result.kind === 'none') return;
      if (result.kind === 'missing') {
        const code = frameMap.get(historyRef.current[historyRef.current.length - 1]!)?.code ?? '';
        const shown = { id: ++counter.current, code: result.target, node: request.node || code };
        setToast(shown);
        toastTimer.current = setTimeout(() => setToast((current) => (current === shown ? null : current)), TOAST_MS);
        return;
      }
      if (result.kind === 'go') {
        transitions.current.push(result.transition);
        applyHistory({ type: 'push', target: result.target });
        show(result.target, result.transition, 'forward');
      } else {
        // Lùi chuyển cảnh ngược lại với cú đi tới đã dẫn tới màn đang xem.
        const kind = transitions.current.pop() ?? result.transition;
        applyHistory({ type: 'back' });
        show(result.target, kind, 'back');
      }
      refocus();
    },
    [frameIds, frameMap, hideToast, applyHistory, show, refocus],
  );

  const back = useCallback(() => activate({ target: BACK_TARGET }), [activate]);

  const resetToStart = useCallback(() => {
    hideToast();
    const before = historyRef.current;
    applyHistory({ type: 'reset', start });
    if (historyRef.current === before) return;
    transitions.current = [];
    show(start, 'slide', 'back');
    refocus();
  }, [start, hideToast, applyHistory, show]);

  const onKey = useCallback(
    (event: KeyLike & { repeat?: boolean }): boolean => {
      const action = prototypeKeyAction(event);
      if (!action) return false;
      if (event.repeat && action !== 'close') return true;
      if (action === 'close') latest.current.onClose();
      else if (action === 'back') back();
      else resetToStart();
      return true;
    },
    [back, resetToStart],
  );

  // Lớp phủ giữ mọi phím: phím tắt của canvas (V, I, C, H, N, M, P, ⇧0/1/2, ⌘=/−, ⌘K) không có tác dụng. Nghe ở pha capture
  // của window để chặn trước các listener của trang; Enter và Space vẫn kích hoạt nút đang focus vì không `preventDefault`.
  const moveFocus = useCallback((backwards: boolean): boolean => {
    const root = dialog.current;
    if (!root) return false;
    const focusable = [...root.querySelectorAll<HTMLElement>('button:not(:disabled)')];
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) return false;
    const active = document.activeElement;
    // Focus đang ở trong iframe (phím Tab do runtime chuyển về): đi tiếp từ chỗ iframe, vì vùng bấm nằm sau iframe trong DOM.
    if (active instanceof HTMLIFrameElement && root.contains(active)) {
      const after = (node: Element) => !!(active.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING);
      const next = backwards ? [...focusable].reverse().find((node) => !after(node)) : focusable.find(after);
      (next ?? (backwards ? last : first)).focus();
      return true;
    }
    if (!root.contains(active) || active === root) {
      (backwards ? last : first).focus();
      return true;
    }
    if (backwards && active === first) {
      last.focus();
      return true;
    }
    if (!backwards && active === last) {
      first.focus();
      return true;
    }
    return false;
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      event.stopPropagation();
      const handled = event.key === 'Tab' ? moveFocus(event.shiftKey) : onKey(event);
      if (handled) event.preventDefault();
    };
    const onKeyUp = (event: KeyboardEvent) => event.stopPropagation();
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
    };
  }, [onKey, moveFocus]);

  const onMessage = useCallback(
    (key: number, message: RuntimeMessage) => {
      const layer = latest.current.layers.find((candidate) => candidate.key === key);
      if (!layer) return;
      const live = layer.phase === 'current' || layer.phase === 'entering';
      if (message.type === 'ready') reveal(key);
      else if (message.type === 'hotspots') setHotspots((all) => ({ ...all, [key]: message.hotspots }));
      else if (message.type === 'nav' && live) activate({ target: message.target, transition: message.transition, node: message.node });
      else if (message.type === 'dead-click' && live) {
        setHotspots((all) => ({ ...all, [key]: message.hotspots }));
        flashHints(message.hotspots);
      } else if (message.type === 'key' && message.phase === 'down') {
        if (message.key === 'Tab') moveFocus(message.shiftKey);
        else onKey(message);
      }
    },
    [reveal, activate, flashHints, onKey, moveFocus],
  );

  const settled = layers.find((layer) => layer.phase === 'current');
  const topKey = layers.find((layer) => (layer.direction === 'forward' ? layer.phase === 'entering' : layer.phase === 'leaving'))?.key;
  const hotLabel = (hotspot: Hotspot): string => {
    const label = hotspot.label || hotspot.target;
    if (hotspot.target === BACK_TARGET) return vi.prototype.hotspotBack(label);
    const target = frameMap.get(hotspot.target);
    return target ? vi.prototype.hotspotTo(label, target.code, target.title) : vi.prototype.hotspotMissing(label, hotspot.target);
  };
  const size = { width: (currentFrame?.width ?? 0) * scale, height: (currentFrame?.height ?? 0) * scale };
  const instantHint = reducedMotion();

  return (
    <div className="proto" role="dialog" aria-modal="true" aria-label={vi.prototype.dialogLabel} tabIndex={-1} ref={dialog} data-testid="proto-overlay">
      <header className="proto__bar glass">
        <div className="proto__bar-group">
          <button className="btn btn--ghost" type="button" disabled={history.length < 2} aria-keyshortcuts="ArrowLeft" onClick={back}>
            <Icon name="chev-l" size={20} />
            {vi.prototype.back}
            <span className="kbd" aria-hidden="true">←</span>
          </button>
          <button className="btn btn--ghost" type="button" aria-keyshortcuts="R" onClick={resetToStart}>
            <Icon name="rotate" size={20} />
            {vi.prototype.reset}
            <span className="kbd" aria-hidden="true">R</span>
          </button>
        </div>
        <h2 className="proto__title" aria-live="polite" data-testid="proto-title">{title}</h2>
        <div className="proto__bar-group proto__bar-group--end">
          <span className="mono proto__scale" data-testid="proto-scale" aria-label={vi.prototype.scale(Math.round(scale * 100))}>{Math.round(scale * 100)}%</span>
          <button className="btn btn--secondary" type="button" onClick={() => latest.current.onOpenOnCanvas(currentId)}>
            <Icon name="open" size={20} />
            {vi.prototype.openOnCanvas}
          </button>
          <span className="topbar__sep" aria-hidden="true" />
          <button className="btn btn--secondary" type="button" aria-keyshortcuts="Escape" onClick={onClose}>
            <Icon name="x" size={20} />
            {vi.prototype.exit}
            <span className="kbd" aria-hidden="true">Esc</span>
          </button>
        </div>
      </header>
      <div className="proto__stage">
        <div className="proto__device" data-testid="proto-device" data-scale={scale} style={size}>
          <div className="proto__clip">
            {layers.map((layer) => {
              const frame = frameMap.get(layer.frameId);
              if (!frame) return null;
              return (
                <ProtoScreen
                  key={layer.key}
                  layer={layer}
                  frame={frame}
                  src={frameUrl(origin, workspace, project, frame.file, appTheme, liveVersions[frame.id] ?? frame.version)}
                  scale={scale}
                  origin={origin}
                  top={layer.key === topKey}
                  onMessage={onMessage}
                  onReveal={reveal}
                />
              );
            })}
          </div>
          <div className="proto__hot">
            {hint && (
              <div key={hint.id}>
                {hint.hotspots.map((hotspot, index) => (
                  <span key={index} className={`navhint ${instantHint ? 'is-on' : 'is-flash'}`} data-testid="proto-hint" style={boxStyle(hotspot, scale)} />
                ))}
              </div>
            )}
            {settled &&
              (hotspots[settled.key] ?? []).map((hotspot, index) => (
                <button
                  key={`${index}-${hotspot.target}`}
                  className="proto__hot-btn"
                  type="button"
                  data-testid="proto-hotspot"
                  data-target={hotspot.target}
                  aria-label={hotLabel(hotspot)}
                  style={{ left: hotspot.rect.x * scale, top: hotspot.rect.y * scale, width: hotspot.rect.width * scale, height: hotspot.rect.height * scale, borderRadius: hotspot.radius * scale }}
                  onClick={() => activate({ target: hotspot.target, transition: hotspot.transition, node: hotspot.node })}
                />
              ))}
          </div>
        </div>
      </div>
      {toast && (
        <div key={toast.id} className="toast proto__toast" role="status" data-testid="proto-toast">
          <span className="toast__icon"><Icon name="info" /></span>
          <div className="toast__body">
            <span className="toast__title">{vi.prototype.missingTitle(toast.code)}</span>
            <span className="toast__sub">{vi.prototype.missingHint(toast.code, toast.node)}</span>
          </div>
        </div>
      )}
    </div>
  );
}
