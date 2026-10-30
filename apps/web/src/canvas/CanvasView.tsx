import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { CanvasSection } from '@studio/contract';
import type { ChecksStore } from '../checks/checks-store.js';
import type { ViolationStore } from '../checks/violation-store.js';
import { ViolationOverlay, type ActiveViolation } from '../checks/ViolationOverlay.js';
import type { CommentStore } from '../comments/comment-store.js';
import { CommentOverlay, type CommentOverlayProps } from '../comments/CommentOverlay.js';
import { vi } from '../i18n/vi.js';
import { InspectOverlay } from '../inspect/InspectOverlay.js';
import type { InspectStore } from '../inspect/inspect-store.js';
import { useInspectState } from '../inspect/useInspect.js';
import { CameraStore } from './camera-store.js';
import { fitBounds, reset100, screenToWorld, zoomAt, type Bounds, type Camera, type Size } from './camera.js';
import { FrameLayer, type AnchorHit } from './FrameLayer.js';
import type { FrameInfo } from './frame-info.js';
import type { ForwardedInput } from './forward.js';
import { attachCanvasInput, createCameraGestures, stepZoom, type CameraGestures, type PanState } from './gestures.js';
import { frameLabelMode } from './layout.js';
import { chooseModes, framesInView, imageLevel } from './lod.js';
import { Minimap } from './Minimap.js';
import { shouldFlyToFrame, type CanvasMode } from './modes.js';
import { OverlayLayer, type FlashEntry } from './OverlayLayer.js';
import { PinchShield } from './shield.js';

export interface CanvasHandle {
  fitAll: () => void;
  fitSelection: () => void;
  /** Bay tới frame; `minZoom` (nếu có) là zoom thấp nhất, ví dụ đủ lớn để frame thành iframe. */
  fitFrame: (id: string, minZoom?: number) => void;
  zoomStep: (direction: 1 | -1) => void;
  zoomTo: (zoom: number) => void;
  /** Camera hiện tại (đọc từ store, không qua React). */
  camera: () => Camera;
  /** Cỡ viewport hiện tại. */
  viewport: () => Size;
  setCamera: (camera: Camera) => void;
  /** Đưa focus về canvas (sau khi đóng ô soạn). */
  focus: () => void;
  /** Bay (cùng thời lượng với mọi lần bay) để `point` (toạ độ thế giới) về giữa canvas, zoom không nhỏ hơn `minZoom`; xong thì resolve. */
  flyToPoint: (point: { x: number; y: number }, minZoom: number) => Promise<void>;
}

interface CanvasViewProps {
  workspace: string;
  project: string;
  sections: readonly CanvasSection[];
  frames: readonly FrameInfo[];
  selectedId: string | null;
  appTheme: string;
  origin: string;
  imageVersions: Readonly<Record<string, string>>;
  snapshotTicks: Readonly<Record<string, number>>;
  liveVersions: Readonly<Record<string, string>>;
  flashes: readonly FlashEntry[];
  minimapVisible: boolean;
  mode: CanvasMode;
  inspect: InspectStore;
  comments: CommentStore;
  checks: ChecksStore;
  violations: ViolationStore;
  /** Vi phạm đang mở ở panel Kiểm: phần tử của nó được tô viền. */
  activeViolation: ActiveViolation | null;
  /** Phần của lớp ghim do trang quản (bộ lọc, thread đang mở, ô soạn); canvas thêm camera, frame và store. */
  commentLayer: Omit<CommentOverlayProps, 'camera' | 'frames' | 'comments'>;
  /** Bấm ở chế độ Góp ý trong iframe: node gần nhất có `data-node` và điểm bấm. */
  onAnchorHit: (frame: string, hit: AnchorHit) => void;
  /** Camera khởi tạo khi canvas có dữ liệu lần đầu: camera trong URL, hoặc vừa frame, hoặc vừa tất cả. */
  initialCamera: (viewport: Size, bounds: Bounds | null) => Camera;
  onSelect: (id: string | null) => void;
  onSettle: (camera: Camera, viewport: Size, visibleFrames: string[]) => void;
  /** Esc: trang quyết định bước kế tiếp theo thứ tự AC11 (đóng popover, bỏ chọn phần tử, về chế độ Xem, bỏ chọn frame). */
  onEscape: () => void;
  /** `true` khi canvas rỗng: hiện khối hướng dẫn. */
  children?: React.ReactNode;
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Thời lượng bay của camera: token `--dur-camera`; 0 khi prefers-reduced-motion (camera tới đích ngay) hoặc token thiếu. */
const flyDuration = (): number => {
  if (reducedMotion()) return 0;
  const value = getComputedStyle(document.documentElement).getPropertyValue('--dur-camera').trim();
  const duration = Number.parseFloat(value);
  if (!Number.isFinite(duration)) return 0;
  return value.endsWith('ms') ? duration : value.endsWith('s') ? duration * 1000 : 0;
};

export const unionBounds = (boxes: readonly Bounds[]): Bounds | null => {
  if (boxes.length === 0) return null;
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
};

/** Thanh gợi ý nổi ở chế độ Inspect: "Giữ ⌥ để đo", đổi thành "Đang đo" khi đang giữ ⌥. */
function MeasureHint({ inspect }: { inspect: InspectStore }) {
  const { measuring } = useInspectState(inspect);
  return (
    <div className="hintbar" role="status">
      <span className={`kbd kbd--box${measuring ? ' is-down' : ''}`} aria-hidden="true">⌥</span>
      <span>{measuring ? vi.inspect.hintMeasure : vi.inspect.hintIdle}</span>
    </div>
  );
}

const isTyping = (target: EventTarget | null) => {
  const element = target as HTMLElement | null;
  return !!element && (element.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName));
};

/** Canvas vô hạn: camera ở ngoài React, `world` ghi transform trong rAF, overlay theo toạ độ màn hình (docs/04 mục 3). */
export const CanvasView = forwardRef<CanvasHandle, CanvasViewProps>(function CanvasView(props, handleRef) {
  const { workspace, project, sections, frames, selectedId, appTheme, origin, imageVersions, snapshotTicks, liveVersions, flashes, minimapVisible, mode, inspect, comments, checks, violations, activeViolation, commentLayer, onAnchorHit, initialCamera, onSelect, onSettle, onEscape, children } = props;
  const store = useMemo(() => new CameraStore({ x: 0, y: 0, z: 1 }), []);
  const element = useRef<HTMLElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState<Size>({ width: 0, height: 0 });
  const [settled, setSettled] = useState<Camera>(store.camera);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const pan = useRef<PanState>({ space: false, hand: false });
  const initialised = useRef(false);
  const flyTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** Iframe đang sống, cũ dùng nhất đứng đầu (LRU, xem `chooseModes`). */
  const liveFrames = useRef<string[]>([]);

  const bounds = useMemo(() => unionBounds([...sections, ...frames]), [sections, frames]);
  const latest = useRef({ frames, selectedId, viewport, bounds, onSelect, onSettle, onEscape });
  latest.current = { frames, selectedId, viewport, bounds, onSelect, onSettle, onEscape };
  /** Cử chỉ camera dùng chung cho sự kiện của canvas và sự kiện runtime chuyển tiếp từ iframe. */
  const gestures = useRef<CameraGestures | null>(null);

  // Cỡ viewport.
  useEffect(() => {
    const target = element.current;
    if (!target) return;
    const measure = () => setViewport({ width: target.clientWidth, height: target.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  // Ghi transform của world và nền lưới trong rAF; will-change chỉ bật khi đang chuyển động.
  useEffect(() => {
    const apply = (camera: Camera) => {
      if (world.current) world.current.style.transform = `translate(${camera.x}px, ${camera.y}px) scale(${camera.z})`;
      element.current?.style.setProperty('--grid-x', `${((camera.x % 16) + 16) % 16}px`);
      element.current?.style.setProperty('--grid-y', `${((camera.y % 16) + 16) % 16}px`);
    };
    apply(store.camera);
    const offFrame = store.onFrame(apply);
    const offMotion = store.onMotion((moving) => world.current?.classList.toggle('is-moving', moving));
    const offSettle = store.onSettle((camera) => {
      setSettled(camera);
      const { frames: all, viewport: size, onSettle: report } = latest.current;
      report(camera, size, framesInView(all, camera, size).map((frame) => frame.id));
    });
    return () => {
      offFrame();
      offMotion();
      offSettle();
    };
  }, [store]);
  useEffect(() => () => store.dispose(), [store]);
  useEffect(() => () => clearTimeout(flyTimer.current), []);

  const fly = useCallback(
    (camera: Camera) => {
      const target = element.current;
      const duration = flyDuration();
      clearTimeout(flyTimer.current);
      if (target && duration > 0) {
        target.classList.add('is-flying');
        flyTimer.current = setTimeout(() => target.classList.remove('is-flying'), duration);
      } else {
        target?.classList.remove('is-flying');
      }
      store.set(camera);
    },
    [store],
  );

  // Camera khởi tạo một lần, khi đã có cỡ viewport và dữ liệu.
  useEffect(() => {
    if (initialised.current || viewport.width === 0 || frames.length === 0) return;
    initialised.current = true;
    const camera = initialCamera(viewport, bounds);
    store.set(camera);
    setSettled(camera);
  }, [viewport, frames.length, bounds, initialCamera, store]);

  const centre = useCallback(() => ({ x: latest.current.viewport.width / 2, y: latest.current.viewport.height / 2 }), []);
  const fitFrame = useCallback(
    (id: string, minZoom = 0) => {
      const frame = latest.current.frames.find((candidate) => candidate.id === id);
      if (!frame) return;
      const { viewport: size } = latest.current;
      const fit = fitBounds(frame, size);
      const z = Math.max(fit.z, minZoom);
      fly(z === fit.z ? fit : { x: size.width / 2 - (frame.x + frame.width / 2) * z, y: size.height / 2 - (frame.y + frame.height / 2) * z, z });
    },
    [fly],
  );

  useImperativeHandle(
    handleRef,
    () => ({
      fitAll: () => latest.current.bounds && fly(fitBounds(latest.current.bounds, latest.current.viewport)),
      fitSelection: () => latest.current.selectedId && fitFrame(latest.current.selectedId),
      fitFrame,
      zoomStep: (direction) => fly(zoomAt(store.camera, centre(), stepZoom(store.camera.z, direction))),
      zoomTo: (zoom) => fly(zoom === 1 ? reset100(store.camera, centre()) : zoomAt(store.camera, centre(), zoom)),
      camera: () => store.camera,
      viewport: () => latest.current.viewport,
      setCamera: (camera) => store.set(camera),
      focus: () => element.current?.focus(),
      flyToPoint: (point, minZoom) => {
        const { viewport: size } = latest.current;
        const z = Math.max(store.camera.z, minZoom);
        fly({ x: size.width / 2 - point.x * z, y: size.height / 2 - point.y * z, z });
        return new Promise((resolve) => setTimeout(resolve, flyDuration()));
      },
    }),
    [store, fly, fitFrame, centre],
  );

  // Cử chỉ: chụm ngón, ⌘ + cuộn, cuộn thường, Space/nút giữa/công cụ H + kéo.
  useEffect(() => {
    const target = element.current;
    if (!target) return;
    const handlers = {
      get: () => store.camera,
      set: (camera: Camera) => store.set(camera),
      origin: () => {
        const box = target.getBoundingClientRect();
        return { x: box.left, y: box.top };
      },
      pageHeight: () => target.clientHeight,
    };
    const shield = new PinchShield((active) => target.classList.toggle('is-shielded', active));
    const shared = createCameraGestures(handlers, (phase) => shield.pinch(phase));
    gestures.current = shared;
    const detach = attachCanvasInput(target, handlers, pan.current, (active) => target.classList.toggle('is-panning', active), shared);
    return () => {
      gestures.current = null;
      shield.dispose();
      detach();
    };
  }, [store]);

  // Runtime chuyển tiếp: cử chỉ đi vào camera như sự kiện của canvas; phím thành keydown/keyup trên canvas, bubble tới
  // các listener phím tắt ở window, nên phím chế độ và phím tắt hoạt động cả khi focus đang ở trong iframe.
  const onForward = useCallback((input: ForwardedInput) => {
    if (input.kind === 'wheel') gestures.current?.wheel(input.event);
    else if (input.kind === 'gesture') gestures.current?.gesture(input.phase, input.event);
    else element.current?.dispatchEvent(new KeyboardEvent(input.type, { ...input.init, bubbles: true, cancelable: true }));
  }, []);

  // Phím tắt (docs/02 mục 11).
  useEffect(() => {
    const target = element.current;
    const setGrab = () => target?.classList.toggle('is-grab', pan.current.space || pan.current.hand);
    const reading = () => latest.current.frames.map((frame) => frame.id);
    const go = (offset: 1 | -1) => {
      const order = reading();
      if (order.length === 0) return;
      const index = latest.current.selectedId ? order.indexOf(latest.current.selectedId) : -1;
      const next = order[(index + offset + order.length) % order.length];
      if (!next) return;
      latest.current.onSelect(next);
      fitFrame(next);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTyping(event.target)) return;
      const mod = event.metaKey || event.ctrlKey;
      if (event.code === 'Space' && !mod) {
        event.preventDefault();
        pan.current.space = true;
        setGrab();
      } else if (mod && (event.code === 'Equal' || event.code === 'NumpadAdd')) {
        event.preventDefault();
        fly(zoomAt(store.camera, centre(), stepZoom(store.camera.z, 1)));
      } else if (mod && (event.code === 'Minus' || event.code === 'NumpadSubtract')) {
        event.preventDefault();
        fly(zoomAt(store.camera, centre(), stepZoom(store.camera.z, -1)));
      } else if (event.shiftKey && !mod && event.code === 'Digit0') {
        event.preventDefault();
        fly(reset100(store.camera, centre()));
      } else if (event.shiftKey && !mod && event.code === 'Digit1') {
        event.preventDefault();
        if (latest.current.bounds) fly(fitBounds(latest.current.bounds, latest.current.viewport));
      } else if (event.shiftKey && !mod && event.code === 'Digit2') {
        event.preventDefault();
        if (latest.current.selectedId) fitFrame(latest.current.selectedId);
      } else if (!mod && !event.altKey && event.code === 'KeyN') {
        event.preventDefault();
        go(event.shiftKey ? -1 : 1);
      } else if (!mod && !event.shiftKey && event.code === 'KeyH') {
        pan.current.hand = !pan.current.hand;
        setGrab();
      } else if (event.key === 'Escape') {
        pan.current.hand = false;
        setGrab();
        latest.current.onEscape();
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') {
        pan.current.space = false;
        setGrab();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [store, fly, fitFrame, centre]);

  // Chọn, hover, bấm đúp: dò frame theo toạ độ thế giới (iframe không nhận sự kiện ở chế độ Xem).
  const frameAt = (event: React.PointerEvent | React.MouseEvent): FrameInfo | undefined => {
    const box = element.current?.getBoundingClientRect();
    if (!box) return undefined;
    const point = screenToWorld(store.camera, { x: event.clientX - box.left, y: event.clientY - box.top });
    return [...frames].reverse().find((frame) => point.x >= frame.x && point.x <= frame.x + frame.width && point.y >= frame.y && point.y <= frame.y + frame.height);
  };

  // `previous` là kết quả của chính hàm này lần trước: cùng đầu vào cho cùng kết quả, nên chạy lại (StrictMode) không đổi tập iframe.
  const modes = useMemo(() => {
    const result = chooseModes(frames, settled, viewport, liveFrames.current);
    liveFrames.current = result.live;
    return result.modes;
  }, [frames, settled, viewport]);
  const level = imageLevel(settled.z, window.devicePixelRatio);
  const labelMode = frameLabelMode(settled.z);

  return (
    <main
      className="canvas"
      data-mode={mode}
      data-app-theme={appTheme}
      ref={element}
      tabIndex={0}
      aria-label={vi.canvas.ariaLabel}
      onClick={(event) => {
        if (pan.current.space || pan.current.hand) return;
        const hit = frameAt(event);
        onSelect(hit?.id ?? null);
        if (hit && shouldFlyToFrame(mode, modes.get(hit.id))) fitFrame(hit.id);
      }}
      onDoubleClick={(event) => {
        const hit = frameAt(event);
        if (hit) fitFrame(hit.id);
      }}
      onPointerMove={(event) => {
        if (event.buttons !== 0) return;
        const hit = frameAt(event)?.id ?? null;
        setHoverId((current) => (current === hit ? current : hit));
      }}
      onPointerLeave={() => setHoverId(null)}
    >
      <div className="canvas__world" ref={world}>
        <FrameLayer workspace={workspace} project={project} frames={frames} modes={modes} level={level} imageVersions={imageVersions} snapshotTicks={snapshotTicks} liveVersions={liveVersions} appTheme={appTheme} origin={origin} mode={mode} inspect={inspect} comments={comments} violations={violations} onForward={onForward} onAnchorHit={onAnchorHit} />
      </div>
      <OverlayLayer
        store={store}
        sections={sections}
        frames={frames}
        labelMode={labelMode}
        selectedId={selectedId}
        hoverId={hoverId}
        flashes={flashes}
        comments={comments}
        checks={checks}
        onSelect={onSelect}
        onZoomTo={fitFrame}
      >
        <ViolationOverlay camera={store} frames={frames} violations={violations} active={activeViolation} appTheme={appTheme} />
        {mode === 'inspect' && <InspectOverlay inspect={inspect} camera={store} frames={frames} />}
        <CommentOverlay camera={store} frames={frames} comments={comments} {...commentLayer} />
      </OverlayLayer>
      {mode === 'inspect' && <MeasureHint inspect={inspect} />}
      {minimapVisible && bounds && frames.length > 0 && <Minimap store={store} frames={frames} bounds={bounds} viewport={viewport} selectedId={selectedId} />}
      {children}
    </main>
  );
});
