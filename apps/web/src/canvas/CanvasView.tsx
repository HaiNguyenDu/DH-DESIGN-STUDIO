import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { CanvasSection } from '@studio/contract';
import { vi } from '../i18n/vi.js';
import { CameraStore } from './camera-store.js';
import { fitBounds, reset100, screenToWorld, zoomAt, type Bounds, type Camera, type Size } from './camera.js';
import { FrameLayer } from './FrameLayer.js';
import type { FrameInfo } from './frame-info.js';
import { attachCanvasInput, stepZoom, type PanState } from './gestures.js';
import { frameLabelMode } from './layout.js';
import { chooseModes } from './lod.js';
import { Minimap } from './Minimap.js';
import { OverlayLayer, type FlashEntry } from './OverlayLayer.js';

export interface CanvasHandle {
  fitAll: () => void;
  fitSelection: () => void;
  fitFrame: (id: string) => void;
  zoomStep: (direction: 1 | -1) => void;
  zoomTo: (zoom: number) => void;
  /** Camera hiện tại (đọc từ store, không qua React). */
  camera: () => Camera;
  /** Cỡ viewport hiện tại. */
  viewport: () => Size;
  setCamera: (camera: Camera) => void;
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
  liveVersions: Readonly<Record<string, string>>;
  flashes: readonly FlashEntry[];
  minimapVisible: boolean;
  /** Camera khởi tạo khi canvas có dữ liệu lần đầu: camera trong URL, hoặc vừa frame, hoặc vừa tất cả. */
  initialCamera: (viewport: Size, bounds: Bounds | null) => Camera;
  onSelect: (id: string | null) => void;
  onSettle: (camera: Camera, viewport: Size, visibleFrames: string[]) => void;
  /** `true` khi canvas rỗng: hiện khối hướng dẫn. */
  children?: React.ReactNode;
}

const FLY_MS = 260;
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const unionBounds = (boxes: readonly Bounds[]): Bounds | null => {
  if (boxes.length === 0) return null;
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
};

const isTyping = (target: EventTarget | null) => {
  const element = target as HTMLElement | null;
  return !!element && (element.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName));
};

/** Canvas vô hạn: camera ở ngoài React, `world` ghi transform trong rAF, overlay theo toạ độ màn hình (docs/04 mục 3). */
export const CanvasView = forwardRef<CanvasHandle, CanvasViewProps>(function CanvasView(props, handleRef) {
  const { workspace, project, sections, frames, selectedId, appTheme, origin, imageVersions, liveVersions, flashes, minimapVisible, initialCamera, onSelect, onSettle, children } = props;
  const store = useMemo(() => new CameraStore({ x: 0, y: 0, z: 1 }), []);
  const element = useRef<HTMLElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState<Size>({ width: 0, height: 0 });
  const [settled, setSettled] = useState<Camera>(store.camera);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const pan = useRef<PanState>({ space: false, hand: false });
  const initialised = useRef(false);

  const bounds = useMemo(() => unionBounds([...sections, ...frames]), [sections, frames]);
  const latest = useRef({ frames, selectedId, viewport, bounds, onSelect, onSettle });
  latest.current = { frames, selectedId, viewport, bounds, onSelect, onSettle };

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
      const modes = chooseModes(all, camera, size);
      report(camera, size, all.filter((frame) => modes.get(frame.id) !== 'placeholder').map((frame) => frame.id));
    });
    return () => {
      offFrame();
      offMotion();
      offSettle();
    };
  }, [store]);
  useEffect(() => () => store.dispose(), [store]);

  const fly = useCallback(
    (camera: Camera) => {
      const target = element.current;
      if (target && !reducedMotion()) {
        target.classList.add('is-flying');
        setTimeout(() => target.classList.remove('is-flying'), FLY_MS);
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
    (id: string) => {
      const frame = latest.current.frames.find((candidate) => candidate.id === id);
      if (frame) fly(fitBounds(frame, latest.current.viewport));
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
    }),
    [store, fly, fitFrame, centre],
  );

  // Cử chỉ: chụm ngón, ⌘ + cuộn, cuộn thường, Space/nút giữa/công cụ H + kéo.
  useEffect(() => {
    const target = element.current;
    if (!target) return;
    return attachCanvasInput(
      target,
      {
        get: () => store.camera,
        set: (camera) => store.set(camera),
        origin: () => {
          const box = target.getBoundingClientRect();
          return { x: box.left, y: box.top };
        },
        pageHeight: () => target.clientHeight,
      },
      pan.current,
      (active) => target.classList.toggle('is-panning', active),
    );
  }, [store]);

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
        latest.current.onSelect(null);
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

  const modes = useMemo(() => chooseModes(frames, settled, viewport), [frames, settled, viewport]);
  const labelMode = frameLabelMode(settled.z);

  return (
    <main
      className="canvas"
      ref={element}
      tabIndex={0}
      aria-label={vi.canvas.ariaLabel}
      onClick={(event) => {
        if (pan.current.space || pan.current.hand) return;
        const hit = frameAt(event);
        onSelect(hit?.id ?? null);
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
        <FrameLayer workspace={workspace} project={project} frames={frames} modes={modes} imageVersions={imageVersions} liveVersions={liveVersions} appTheme={appTheme} origin={origin} />
      </div>
      <OverlayLayer
        store={store}
        sections={sections}
        frames={frames}
        labelMode={labelMode}
        selectedId={selectedId}
        hoverId={hoverId}
        flashes={flashes}
        onSelect={onSelect}
        onZoomTo={fitFrame}
      />
      {minimapVisible && bounds && frames.length > 0 && <Minimap store={store} frames={frames} bounds={bounds} viewport={viewport} selectedId={selectedId} />}
      {children}
    </main>
  );
});
