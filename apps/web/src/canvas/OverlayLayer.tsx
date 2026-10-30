import { memo, useMemo, useRef, type ReactNode } from 'react';
import type { CanvasSection } from '@studio/contract';
import type { ChecksStore, FrameBadge } from '../checks/checks-store.js';
import { useFrameBadge } from '../checks/useChecks.js';
import type { CommentStore } from '../comments/comment-store.js';
import { useOpenCount } from '../comments/useComments.js';
import { vi } from '../i18n/vi.js';
import { Icon } from '../shell/Icon.js';
import type { CameraStore } from './camera-store.js';
import { fullLabel, type FrameInfo } from './frame-info.js';
import { StatusMark } from './StatusControl.js';
import { SECTION_LABEL_GAP } from './layout.js';
import type { FrameLabelMode } from './layout.js';
import { useScreenRect } from './useScreenRect.js';

type Rect = { x: number; y: number; width: number; height: number };

const placeLabel = (element: HTMLElement, rect: Rect) => {
  element.style.transform = `translate(${rect.x}px, ${rect.y - 28}px)`;
  element.style.maxWidth = `${Math.max(24, rect.width)}px`;
};
/** Nhãn section nằm trên dòng nhãn frame: cách hàng frame 40 (thế giới), nhưng không bao giờ sát hơn 48 px màn hình (trên dòng nhãn frame). */
const SECTION_LABEL_MIN_OFFSET = 48;
const placeSectionLabel = (element: HTMLElement, rect: Rect) => {
  element.style.transform = `translate(${rect.x}px, ${rect.y - Math.max(rect.height, SECTION_LABEL_MIN_OFFSET)}px)`;
};
const placeBox = (element: HTMLElement, rect: Rect) => {
  element.style.transform = `translate(${rect.x}px, ${rect.y}px)`;
  element.style.width = `${rect.width}px`;
  element.style.height = `${rect.height}px`;
};

/** Chấm kiểm trên nhãn frame: vòng nhỏ khi đang chạy, số lỗi Chặn chưa miễn trừ (tooltip theo từng theme), hoặc dấu hỏi khi bộ kiểm lỗi. */
function CheckBadge({ badge }: { badge: FrameBadge }) {
  if (badge.kind === 'running') return <span className="ring" role="status" aria-label={vi.checks.frameRunning} data-testid="frame-checking" />;
  if (badge.kind === 'unknown') return <span className="fg-secondary" role="img" aria-label={vi.checks.frameUnknown} title={vi.checks.frameUnknown} data-testid="frame-unknown"><Icon name="help" size={12} /></span>;
  const detail = badge.byTheme.map((item) => vi.checks.frameBadgeDetail(item.count, vi.checks.themeName(item.theme))).join(', ');
  return (
    <span className="count count--error has-tip" role="img" aria-label={vi.checks.frameBadge(badge.count, detail)} data-testid="frame-blocking">
      {badge.count}
      <span className="tooltip" role="tooltip">{detail}</span>
    </span>
  );
}

const FrameLabel = memo(function FrameLabel({
  store,
  comments,
  checks,
  frame,
  mode,
  selected,
  onSelect,
  onZoomTo,
}: {
  store: CameraStore;
  comments: CommentStore;
  checks: ChecksStore;
  frame: FrameInfo;
  mode: FrameLabelMode;
  selected: boolean;
  onSelect: (id: string) => void;
  onZoomTo: (id: string) => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const openComments = useOpenCount(comments, frame.id);
  const badge = useFrameBadge(checks, frame.id);
  useScreenRect(store, ref, frame, placeLabel);
  if (mode === 'hidden') return null;
  const text = mode === 'full' ? fullLabel(frame) : frame.code;
  return (
    <button
      ref={ref}
      className="flabel"
      type="button"
      data-label={frame.id}
      style={{ left: 0, top: 0, color: selected ? 'var(--color-accent)' : undefined, willChange: 'transform' }}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(frame.id);
      }}
      onDoubleClick={(event) => {
        event.stopPropagation();
        onZoomTo(frame.id);
      }}
    >
      {frame.kind === 'screen' && mode === 'full' ? (
        <>
          <span className="mono">{frame.code}</span>
          <span className="fnode__name">{frame.title}</span>
        </>
      ) : (
        <span className="fnode__name">{text}</span>
      )}
      {frame.kind === 'screen' && frame.status && <StatusMark status={frame.status} />}
      {openComments > 0 && (
        <span className="meta-count meta-count--comment" role="img" aria-label={vi.comments.openCount(openComments)} data-testid="frame-comments">
          <Icon name="msg" size={12} />
          <span className="mono">{openComments}</span>
        </span>
      )}
      {badge && <CheckBadge badge={badge} />}
    </button>
  );
});

const SectionLabel = memo(function SectionLabel({ store, section }: { store: CameraStore; section: CanvasSection }) {
  const ref = useRef<HTMLDivElement>(null);
  // Hộp tham chiếu là khoảng cách nhãn → hàng frame (40 thế giới); mép dưới của hộp là mép trên hàng frame.
  const bounds = useMemo(() => ({ x: section.x, y: section.y + SECTION_LABEL_GAP, width: section.width, height: SECTION_LABEL_GAP }), [section]);
  useScreenRect(store, ref, bounds, placeSectionLabel);
  return (
    <div ref={ref} className="slabel" style={{ left: 0, top: 0, willChange: 'transform' }}>
      {section.name}
    </div>
  );
});

/** Viền theo toạ độ màn hình: dày 1 hoặc 2 px bất kể zoom. */
function Ring({ store, frame, className, testId }: { store: CameraStore; frame: FrameInfo; className: string; testId: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useScreenRect(store, ref, frame, placeBox);
  return <div ref={ref} className={className} data-testid={testId} style={{ left: 0, top: 0 }} />;
}

export interface FlashEntry {
  id: string;
  key: number;
}

interface OverlayLayerProps {
  store: CameraStore;
  sections: readonly CanvasSection[];
  frames: readonly FrameInfo[];
  labelMode: FrameLabelMode;
  selectedId: string | null;
  hoverId: string | null;
  flashes: readonly FlashEntry[];
  comments: CommentStore;
  checks: ChecksStore;
  onSelect: (id: string) => void;
  onZoomTo: (id: string) => void;
  /** Phần overlay của chế độ (Inspect), vẽ trên nhãn và viền frame. */
  children?: ReactNode;
}

/** Lớp overlay theo toạ độ màn hình (nhãn, viền chọn, viền loé), nằm ngoài `world` để cỡ chữ và nét 1 px không đổi theo zoom. */
export function OverlayLayer({ store, sections, frames, labelMode, selectedId, hoverId, flashes, comments, checks, onSelect, onZoomTo, children }: OverlayLayerProps) {
  const byId = useMemo(() => new Map(frames.map((frame) => [frame.id, frame])), [frames]);
  const selected = selectedId ? byId.get(selectedId) : undefined;
  const hover = hoverId && hoverId !== selectedId ? byId.get(hoverId) : undefined;
  return (
    <div className="overlay">
      {sections.map((section) => <SectionLabel key={section.id} store={store} section={section} />)}
      {frames.map((frame) => (
        <FrameLabel key={frame.id} store={store} comments={comments} checks={checks} frame={frame} mode={labelMode} selected={frame.id === selectedId} onSelect={onSelect} onZoomTo={onZoomTo} />
      ))}
      {hover && <Ring store={store} frame={hover} className="fhover" testId="hover-ring" />}
      {selected && <Ring store={store} frame={selected} className="fsel" testId="selection-ring" />}
      {flashes.map((flash) => {
        const frame = byId.get(flash.id);
        return frame ? <Ring key={`${flash.id}-${flash.key}`} store={store} frame={frame} className="fflash" testId="flash-ring" /> : null;
      })}
      {children}
    </div>
  );
}
