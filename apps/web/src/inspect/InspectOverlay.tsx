import { useMemo, useRef } from 'react';
import type { CameraStore } from '../canvas/camera-store.js';
import type { FrameInfo } from '../canvas/frame-info.js';
import { useScreenRect } from '../canvas/useScreenRect.js';
import { vi } from '../i18n/vi.js';
import { formatPx, measure, type Box, type MeasureLine } from './measure.js';
import { useInspectState } from './useInspect.js';
import type { InspectStore } from './inspect-store.js';

type Screen = { x: number; y: number; width: number; height: number };

/** Nhãn nằm trên hộp; hộp sát mép trên của canvas thì lật xuống dưới để không bị cắt. */
const TAG_ROOM = 28;

/** Viền và đường đo làm tròn về điểm ảnh của màn hình: nét 1 px luôn sắc, ở mọi mức zoom. */
const placeRing = (element: HTMLElement, rect: Screen) => {
  const x = Math.round(rect.x);
  const y = Math.round(rect.y);
  element.style.transform = `translate(${x}px, ${y}px)`;
  element.style.width = `${Math.round(rect.x + rect.width) - x}px`;
  element.style.height = `${Math.round(rect.y + rect.height) - y}px`;
  element.classList.toggle('is-below', y < TAG_ROOM);
};

const placeHorizontal = (element: HTMLElement, rect: Screen) => {
  element.style.transform = `translate(${Math.round(rect.x)}px, ${Math.round(rect.y)}px)`;
  element.style.width = `${Math.round(rect.width)}px`;
};

const placeVertical = (element: HTMLElement, rect: Screen) => {
  element.style.transform = `translate(${Math.round(rect.x)}px, ${Math.round(rect.y)}px)`;
  element.style.height = `${Math.round(rect.height)}px`;
};

const placeAt = (element: HTMLElement, rect: Screen) => {
  element.style.transform = `translate(${Math.round(rect.x)}px, ${Math.round(rect.y)}px)`;
};

/** Hộp trong frame (CSS px của frame) sang hộp thế giới: iframe đặt ở góc của frame, không co giãn. */
const inWorld = (frame: FrameInfo, box: Box): Box => ({ x: frame.x + box.x, y: frame.y + box.y, width: box.width, height: box.height });

interface RingProps {
  camera: CameraStore;
  frame: FrameInfo;
  box: Box;
  className: string;
  testId: string;
  tag?: string;
}

/** Viền 1 px (hover) hoặc 2 px (chọn) theo toạ độ màn hình, kèm nhãn `node · W × H` cỡ cố định. */
function Ring({ camera, frame, box, className, testId, tag }: RingProps) {
  const ref = useRef<HTMLDivElement>(null);
  const { x, y, width, height } = box;
  const world = useMemo(() => inWorld(frame, { x, y, width, height }), [frame, x, y, width, height]);
  useScreenRect(camera, ref, world, placeRing);
  return (
    <div ref={ref} className={`ohl ${className}`} data-testid={testId} style={{ left: 0, top: 0 }}>
      {tag && <span className="ohl__tag">{tag}</span>}
    </div>
  );
}

/** Một đường đo: thân 1 px, hai đầu có gạch ngang, số px ở giữa. Chỉ có đường dọc hoặc ngang, nên một trục luôn dày đúng 1 px. */
function Line({ camera, frame, line }: { camera: CameraStore; frame: FrameInfo; line: MeasureLine }) {
  const body = useRef<HTMLDivElement>(null);
  const tag = useRef<HTMLSpanElement>(null);
  const horizontal = line.orientation === 'h';
  const { x, y, length } = line;
  const bodyBox = useMemo(() => inWorld(frame, { x, y, width: horizontal ? length : 0, height: horizontal ? 0 : length }), [frame, x, y, length, horizontal]);
  const midBox = useMemo(() => inWorld(frame, { x: horizontal ? x + length / 2 : x, y: horizontal ? y : y + length / 2, width: 0, height: 0 }), [frame, x, y, length, horizontal]);
  useScreenRect(camera, body, bodyBox, horizontal ? placeHorizontal : placeVertical);
  useScreenRect(camera, tag, midBox, placeAt);
  return (
    <>
      <div ref={body} className={`mline mline--${line.orientation}`} data-testid="measure-line" style={{ left: 0, top: 0 }} />
      <span ref={tag} className={`mtag mtag--${line.orientation}`} data-testid="measure-value" style={{ left: 0, top: 0 }}>{formatPx(line.value)}</span>
    </>
  );
}

interface InspectOverlayProps {
  inspect: InspectStore;
  camera: CameraStore;
  frames: readonly FrameInfo[];
}

/** Overlay Inspect (toạ độ màn hình): viền hover và chọn, nhãn, đường đo ⌥. Màu lấy từ token `--ov-*`. */
export function InspectOverlay({ inspect, camera, frames }: InspectOverlayProps) {
  const { hover, selected, measuring } = useInspectState(inspect);
  const byId = useMemo(() => new Map(frames.map((frame) => [frame.id, frame])), [frames]);
  const selectedFrame = selected ? byId.get(selected.frame) : undefined;
  const hoverFrame = hover ? byId.get(hover.frame) : undefined;

  const sameNode = !!hover && !!selected && hover.frame === selected.frame && hover.target.node === selected.info.node;
  const measureLines = useMemo(
    () => (measuring && selected && hover && !sameNode && hover.frame === selected.frame ? measure(selected.info.rect, hover.target.rect) : []),
    [measuring, selected, hover, sameNode],
  );
  const measuringNow = measuring && selectedFrame !== undefined && hoverFrame === selectedFrame && !sameNode;

  return (
    <>
      {hover && hoverFrame && !sameNode && (
        <Ring
          camera={camera}
          frame={hoverFrame}
          box={hover.target.rect}
          className={measuringNow ? 'ohl--err' : ''}
          testId="inspect-hover"
          tag={measuringNow ? undefined : vi.inspect.nodeLabel(hover.target.node, formatPx(hover.target.rect.width), formatPx(hover.target.rect.height))}
        />
      )}
      {selected && selectedFrame && (
        <Ring
          camera={camera}
          frame={selectedFrame}
          box={selected.info.rect}
          className="ohl--selected"
          testId="inspect-selection"
          tag={vi.inspect.nodeLabel(selected.info.node, formatPx(selected.info.rect.width), formatPx(selected.info.rect.height))}
        />
      )}
      {selectedFrame && measureLines.map((line, index) => <Line key={index} camera={camera} frame={selectedFrame} line={line} />)}
    </>
  );
}
