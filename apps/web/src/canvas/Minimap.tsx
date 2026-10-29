import { useEffect, useMemo, useRef } from 'react';
import { vi } from '../i18n/vi.js';
import type { CameraStore } from './camera-store.js';
import type { Bounds, Camera, Size } from './camera.js';
import type { FrameInfo } from './frame-info.js';
import { cameraCenteredOn, minimapToWorld, minimapTransform, viewRect, worldToMinimap } from './minimap-math.js';

interface MinimapProps {
  store: CameraStore;
  frames: readonly FrameInfo[];
  bounds: Bounds;
  viewport: Size;
  selectedId: string | null;
}

/** Minimap 200 × 140: các màn thu nhỏ và khung nhìn kéo được. Khung nhìn cập nhật cùng rAF với camera. */
export function Minimap({ store, frames, bounds, viewport, selectedId }: MinimapProps) {
  const root = useRef<HTMLDivElement>(null);
  const view = useRef<HTMLSpanElement>(null);
  const transform = useMemo(() => minimapTransform(bounds), [bounds]);
  const drag = useRef<{ dx: number; dy: number } | null>(null);

  useEffect(() => {
    const element = view.current;
    if (!element) return;
    const apply = (camera: Camera) => {
      const rect = viewRect(transform, camera, viewport);
      element.style.left = `${rect.x}px`;
      element.style.top = `${rect.y}px`;
      element.style.width = `${rect.width}px`;
      element.style.height = `${rect.height}px`;
    };
    apply(store.camera);
    return store.onFrame(apply);
  }, [store, transform, viewport]);

  const pointerWorld = (event: React.PointerEvent) => {
    const box = root.current?.getBoundingClientRect();
    return minimapToWorld(transform, { x: event.clientX - (box?.left ?? 0), y: event.clientY - (box?.top ?? 0) });
  };
  const centerOf = () => ({ x: (viewport.width / 2 - store.camera.x) / store.camera.z, y: (viewport.height / 2 - store.camera.y) / store.camera.z });
  const moveTo = (center: { x: number; y: number }) => store.set(cameraCenteredOn(store.camera, center, viewport));

  const selected = frames.find((frame) => frame.id === selectedId);
  return (
    <div
      ref={root}
      className="minimap"
      role="img"
      aria-label={vi.canvas.minimap(frames.length, selected?.code ?? null)}
      onPointerDown={(event) => {
        event.stopPropagation();
        const world = pointerWorld(event);
        const center = centerOf();
        const onView = event.target === view.current;
        drag.current = onView ? { dx: center.x - world.x, dy: center.y - world.y } : { dx: 0, dy: 0 };
        if (!onView) moveTo(world);
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (!drag.current) return;
        const world = pointerWorld(event);
        moveTo({ x: world.x + drag.current.dx, y: world.y + drag.current.dy });
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
    >
      {frames.map((frame) => {
        const origin = worldToMinimap(transform, frame);
        return (
          <span
            key={frame.id}
            className={`minimap__rect${frame.id === selectedId ? ' is-selected' : ''}`}
            style={{ left: origin.x, top: origin.y, width: Math.max(2, frame.width * transform.scale), height: Math.max(2, frame.height * transform.scale) }}
          />
        );
      })}
      <span ref={view} className="minimap__view" aria-label={vi.canvas.minimapView} />
    </div>
  );
}
