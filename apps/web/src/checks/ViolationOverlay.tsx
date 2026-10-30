import { useMemo, useRef, useSyncExternalStore } from 'react';
import type { CheckFinding } from '@studio/contract';
import type { CameraStore } from '../canvas/camera-store.js';
import type { FrameInfo } from '../canvas/frame-info.js';
import { useScreenRect } from '../canvas/useScreenRect.js';
import { Icon } from '../shell/Icon.js';
import type { ViolationStore } from './violation-store.js';

type Screen = { x: number; y: number; width: number; height: number };

/** Hộp đặt đúng toạ độ màn hình của hộp thế giới, không làm tròn: viền khớp phần tử trong iframe. */
const placeBox = (element: HTMLElement, rect: Screen) => {
  element.style.transform = `translate(${rect.x}px, ${rect.y}px)`;
  element.style.width = `${rect.width}px`;
  element.style.height = `${rect.height}px`;
};

export interface ActiveViolation {
  frame: string;
  finding: Pick<CheckFinding, 'rule' | 'theme' | 'node' | 'rect'>;
}

interface Props {
  camera: CameraStore;
  frames: readonly FrameInfo[];
  violations: ViolationStore;
  active: ActiveViolation | null;
  appTheme: string;
}

function Box({ camera, world, left, rule }: { camera: CameraStore; world: Screen; left: boolean; rule: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useScreenRect(camera, ref, world, placeBox);
  return (
    <div ref={ref} className={`violation violation--tag-below${left ? ' v-left' : ''}`} data-testid="violation" data-rule={rule} style={{ left: 0, top: 0 }}>
      <span className="violation__tag"><Icon name="alert" size={12} />{rule}</span>
    </div>
  );
}

/** Viền `.violation` (2 px đứt nét, error) quanh phần tử vi phạm kèm nhãn mã luật; chỉ hiện khi canvas đang ở theme của lỗi. */
export function ViolationOverlay({ camera, frames, violations, active, appTheme }: Props) {
  const box = useSyncExternalStore(violations.subscribe, () => violations.state);
  const frame = active ? frames.find((candidate) => candidate.id === active.frame) : undefined;
  // Hộp của iframe đang sống; chưa có (ảnh chụp, iframe chưa ready) thì dùng hộp lúc kiểm cùng theme.
  const live = box && active && box.target.frame === active.frame && box.target.node === active.finding.node ? box.rect : null;
  const rect = live ?? active?.finding.rect;
  const world = useMemo(() => (frame && rect ? { x: frame.x + rect.x, y: frame.y + rect.y, width: rect.width, height: rect.height } : undefined), [frame, rect]);
  if (!active || !frame || !world || !rect || active.finding.theme !== appTheme) return null;
  return <Box camera={camera} world={world} left={rect.x < frame.width / 2} rule={active.finding.rule} />;
}
