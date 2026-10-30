import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { CompareResponse } from '@studio/contract';
import { ApiError, api, compareImageUrl } from '../api/client.js';
import type { FrameInfo } from '../canvas/frame-info.js';
import { vi } from '../i18n/vi.js';
import { Icon } from '../shell/Icon.js';
import { Segmented } from '../shell/Segmented.js';
import { useStudioTheme } from '../theme/StudioThemeProvider.js';
import { clampPosition, compareModeForKey, defaultPair, fitSize, formatPercent, type CompareMode, type Size, type VersionOption } from './compare.js';
import { frameName } from './parts.js';

/** Đệm quanh khung trong vùng nội dung (`--space-lg`) và hàng nhãn của Thanh trượt (32 px, C5). */
const BODY_PAD = 24;
const LABEL_ROW = 32;
const SLIDER_STEP = 1;
const SLIDER_STEP_BIG = 10;

type DiffState = { state: 'loading' } | { state: 'ready'; data: CompareResponse } | { state: 'error'; missing: boolean };

export interface CompareOverlayProps {
  workspace: string;
  project: string;
  frameId: string;
  frame: FrameInfo | undefined;
  /** Phiên bản chọn được (ảnh chốt của các vòng, rồi phiên bản hiện tại). */
  options: readonly VersionOption[];
  current: string | undefined;
  themes: readonly string[];
  /** Theme app đang xem: cả ba kiểu so trong theme này (đổi được, áp cho cả hai bản). */
  appTheme: string;
  onClose: () => void;
}

/** Ảnh 2x của một phiên bản; không có ảnh thì hiện chỗ trống có nhãn. */
function VersionImage({ url, label }: { url: string; label: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span className="cmp-missing" role="img" aria-label={label}>
        <Icon name="image" />
        {vi.review.noSnapshot}
      </span>
    );
  }
  return <img src={url} alt={label} draggable={false} onError={() => setFailed(true)} />;
}

/** Lớp phủ So sánh phiên bản (AC20, mockup review-compare): Cạnh nhau, Thanh trượt, Khác biệt; phím 1/2/3 đổi kiểu, Esc đóng. */
export function CompareOverlay({ workspace, project, frameId, frame, options, current, themes, appTheme, onClose }: CompareOverlayProps) {
  const dialog = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLElement>(null);
  const handle = useRef<HTMLButtonElement>(null);
  const studioTheme = useStudioTheme().theme;
  const initial = defaultPair(options, current);
  const [mode, setMode] = useState<CompareMode>('side');
  const [a, setA] = useState(initial?.a ?? '');
  const [b, setB] = useState(initial?.b ?? '');
  const [theme, setTheme] = useState(appTheme);
  const [position, setPosition] = useState(50);
  const [box, setBox] = useState<Size>({ width: 0, height: 0 });
  const [diff, setDiff] = useState<DiffState>({ state: 'loading' });

  const name = frameName(frameId, frame);
  const labelOf = (version: string) => {
    const option = options.find((candidate) => candidate.version === version);
    return option ? vi.review.versionLabel(option.index, option.round) : version;
  };
  const labelA = labelOf(a);
  const labelB = labelOf(b);
  const themeName = vi.checks.themeName(theme);
  const size: Size = { width: frame?.width ?? 0, height: frame?.height ?? 0 };

  const latest = useRef({ onClose, mode });
  latest.current = { onClose, mode };

  // Focus vào lớp phủ khi mở, trả về chỗ cũ (nút So sánh) khi đóng.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.current?.focus({ preventScroll: true });
    return () => opener?.focus({ preventScroll: true });
  }, []);

  useLayoutEffect(() => {
    const element = body.current;
    if (!element) return;
    const measure = () => setBox({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [mode]);

  // Kiểu Khác biệt: so qua compare API ở theme app đang chọn; màu tô theo theme Studio.
  useEffect(() => {
    if (mode !== 'diff' || !a || !b) return;
    let alive = true;
    setDiff({ state: 'loading' });
    api.compare(workspace, project, { frame: frameId, a, b, theme, scheme: studioTheme }).then(
      (data) => alive && setDiff({ state: 'ready', data }),
      (error: unknown) => alive && setDiff({ state: 'error', missing: error instanceof ApiError && error.code === 'SNAPSHOT_NOT_FOUND' }),
    );
    return () => {
      alive = false;
    };
  }, [mode, workspace, project, frameId, a, b, theme, studioTheme]);

  const moveFocus = useCallback((backwards: boolean) => {
    const root = dialog.current;
    if (!root) return;
    const focusable = [...root.querySelectorAll<HTMLElement>('button:not(:disabled), select:not(:disabled)')];
    const index = focusable.indexOf(document.activeElement as HTMLElement);
    const next = index === -1 ? (backwards ? focusable.length - 1 : 0) : (index + (backwards ? -1 : 1) + focusable.length) % focusable.length;
    focusable[next]?.focus();
  }, []);

  // Lớp phủ giữ mọi phím (phím tắt của canvas phía sau không chạy). Nghe ở pha capture của window như lớp phủ Prototype.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      event.stopPropagation();
      if (event.key === 'Escape') {
        event.preventDefault();
        latest.current.onClose();
        return;
      }
      if (event.key === 'Tab') {
        event.preventDefault();
        moveFocus(event.shiftKey);
        return;
      }
      const next = compareModeForKey(event);
      if (next) {
        event.preventDefault();
        setMode(next);
        return;
      }
      if (latest.current.mode === 'slider' && document.activeElement === handle.current) {
        const step = event.shiftKey ? SLIDER_STEP_BIG : SLIDER_STEP;
        const delta = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
        if (delta !== 0) {
          event.preventDefault();
          setPosition((value) => clampPosition(value + delta));
        } else if (event.key === 'Home' || event.key === 'End') {
          event.preventDefault();
          setPosition(event.key === 'Home' ? 0 : 100);
        }
      }
    };
    const onKeyUp = (event: KeyboardEvent) => event.stopPropagation();
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
    };
  }, [moveFocus]);

  const dragTo = (event: ReactPointerEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width > 0) setPosition(clampPosition(((event.clientX - rect.left) / rect.width) * 100));
  };

  const inner = (extra: number, columns: number): Size => ({ width: box.width / columns - BODY_PAD * 2, height: box.height - BODY_PAD * 2 - extra });
  const image = (version: string) => compareImageUrl(workspace, project, frameId, version, theme);
  const versionSelect = (value: string, onChange: (version: string) => void, label: string) => (
    <div className="field field--sm cmp-bar__field" title={value}>
      <div className="field__control">
        <select className="field__select" aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
          {options.map((option) => (
            <option key={option.version} value={option.version}>{vi.review.versionLabel(option.index, option.round)}</option>
          ))}
        </select>
        <Icon name="chev" size={12} className="field__chevron" />
      </div>
    </div>
  );

  const versionLabel = (label: string, version: string) => (
    <div className="cmp-label">
      <span className="cmp-label__name">{label}</span>
      <span className="mono cmp-label__meta">{version}</span>
    </div>
  );

  let content;
  if (mode === 'side') {
    const fit = fitSize(inner(0, 2), size);
    content = (
      <>
        <div className="cmp-labels">
          {versionLabel(labelA, a)}
          {versionLabel(labelB, b)}
        </div>
        <main className="cmp-cols" ref={body} data-testid="compare-side">
          {[a, b].map((version, index) => (
            <div key={index} className="cmp-col">
              <div className="cmp-frame" style={fit}>
                <VersionImage key={image(version)} url={image(version)} label={vi.review.versionImage(name, index === 0 ? labelA : labelB, themeName)} />
              </div>
            </div>
          ))}
        </main>
      </>
    );
  } else if (mode === 'slider') {
    const fit = fitSize(inner(LABEL_ROW, 1), size);
    content = (
      <main className="cmp-body" ref={body} data-testid="compare-slider">
        <div className="cmp-stack" style={{ width: fit.width }}>
          {/* Nhãn phiên bản nằm trên khung, trong hàng 32 px, không đè nội dung frame (C5). */}
          <div className="cmp-slider-labels">
            <span className="cmp-label__name">{labelA}</span>
            <span className="cmp-label__name">{labelB}</span>
          </div>
          <div
            className="cmp-slider"
            role="group"
            aria-label={vi.review.sliderAria(labelA, labelB, themeName)}
            style={{ ...fit, ['--pos' as string]: `${position}%` }}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              dragTo(event);
              handle.current?.focus({ preventScroll: true });
            }}
            onPointerMove={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) dragTo(event);
            }}
          >
            <div className="cmp-slider__layer">
              <VersionImage key={image(a)} url={image(a)} label={vi.review.versionImage(name, labelA, themeName)} />
            </div>
            <div className="cmp-slider__layer cmp-slider__layer--after">
              <VersionImage key={image(b)} url={image(b)} label={vi.review.versionImage(name, labelB, themeName)} />
            </div>
            <span className="cmp-slider__line" aria-hidden="true" />
            <button
              ref={handle}
              type="button"
              className="cmp-slider__handle"
              role="slider"
              aria-label={vi.review.sliderHandle}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(position)}
              data-testid="compare-handle"
            >
              <Icon name="arrows-lr" />
            </button>
          </div>
        </div>
      </main>
    );
  } else {
    const diffSize = diff.state === 'ready' ? { width: Math.max(size.width, diff.data.width / 2), height: Math.max(size.height, diff.data.height / 2) } : size;
    const fit = fitSize(inner(0, 1), diffSize);
    const scale = diffSize.width > 0 ? fit.width / diffSize.width : 0;
    content = (
      <>
        <div className="cmp-labels">
          <div className="cmp-label">
            <span className="cmp-label__name">{vi.review.versionPair(labelA, labelB)}</span>
            <span className="mono cmp-label__meta">{`${a}, ${b}`}</span>
          </div>
          <div className="cmp-label">
            <span className="cmp-label__end">
              <span className="diff-legend"><span className="diff-legend__swatch" aria-hidden="true" />{vi.review.diffLegend}</span>
              <span className="diff-stat" data-testid="compare-percent" aria-live="polite">
                {diff.state === 'ready' ? vi.review.diffStat(formatPercent(diff.data.percent)) : diff.state === 'loading' ? vi.review.diffLoading : diff.missing ? vi.review.diffMissing : vi.review.diffFailed}
              </span>
            </span>
          </div>
        </div>
        <main className="cmp-body" ref={body} data-testid="compare-diff">
          <div className="cmp-frame" style={fit}>
            <div className="cmp-diff__base" style={{ width: size.width * scale, height: size.height * scale }}>
              <VersionImage key={image(b)} url={image(b)} label={vi.review.versionImage(name, labelB, themeName)} />
            </div>
            {diff.state === 'ready' && <img className="cmp-diff__overlay" src={diff.data.diffUrl} alt={vi.review.diffImage(name, labelA, labelB)} draggable={false} />}
          </div>
          {diff.state === 'error' && diff.missing && <span className="mono cmp-hint">{vi.review.diffMissingHint(`${workspace}/${project}`)}</span>}
        </main>
      </>
    );
  }

  return (
    <div className="cmp" role="dialog" aria-modal="true" aria-label={vi.review.compareDialog(name)} tabIndex={-1} ref={dialog} data-testid="compare-overlay" data-mode={mode}>
      <header className="cmp-bar">
        <div className="cmp-bar__left">
          <span className="cmp-bar__title">
            {frame && frame.kind !== 'system' ? (<><span className="mono">{frame.parent ?? frame.code} ·</span>{frame.title}</>) : name}
          </span>
          {frame && <span className="mono cmp-bar__meta">{vi.review.compareSize(frame.device, frame.width, frame.height)}</span>}
        </div>
        <div className="cmp-bar__vers">
          {versionSelect(a, setA, vi.review.compareBefore)}
          <Icon name="arrow-r" className="cmp-bar__arrow" />
          {versionSelect(b, setB, vi.review.compareAfter)}
          {themes.length > 1 && (
            <>
              <span className="topbar__sep" aria-hidden="true" />
              <div className="field field--sm cmp-bar__theme">
                <div className="field__control">
                  <Icon name="sun" />
                  <select className="field__select" aria-label={vi.review.compareTheme} value={theme} onChange={(event) => setTheme(event.target.value)}>
                    {themes.map((option) => (
                      <option key={option} value={option}>{vi.review.compareThemeOption(vi.checks.themeName(option))}</option>
                    ))}
                  </select>
                  <Icon name="chev" size={12} className="field__chevron" />
                </div>
              </div>
            </>
          )}
        </div>
        <span className="cmp-bar__grow" />
        <Segmented
          label={vi.review.compareModes}
          value={mode}
          onChange={setMode}
          options={[
            { value: 'side', label: <>{vi.review.compareSide} <span className="kbd">1</span></> },
            { value: 'slider', label: <>{vi.review.compareSlider} <span className="kbd">2</span></> },
            { value: 'diff', label: <>{vi.review.compareDiff} <span className="kbd">3</span></> },
          ]}
        />
        <span className="cmp-bar__grow" />
        <button type="button" className="btn btn--ghost btn--sm" aria-keyshortcuts="Escape" onClick={onClose}>
          <Icon name="x" />
          {vi.review.compareClose}
          <span className="kbd kbd--box" aria-hidden="true">Esc</span>
        </button>
      </header>
      {content}
      <footer className="cmp-foot" aria-hidden="true">
        <span className="kbd kbd--box">1</span>
        <span className="kbd kbd--box">2</span>
        <span className="kbd kbd--box">3</span>
        <span>{vi.review.keysMode}</span>
        <span>·</span>
        <span className="kbd kbd--box">Esc</span>
        <span>{vi.review.keysClose}</span>
      </footer>
    </div>
  );
}
