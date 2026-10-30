import { memo, useMemo, useRef } from 'react';
import type { Comment } from '@studio/contract';
import type { Anchor } from '@studio/contract/anchor';
import type { CameraStore } from '../canvas/camera-store.js';
import type { FrameInfo } from '../canvas/frame-info.js';
import { useScreenRect } from '../canvas/useScreenRect.js';
import { vi } from '../i18n/vi.js';
import { Icon } from '../shell/Icon.js';
import { AnchoredPopover } from './AnchoredPopover.js';
import type { CommentStore, PinPosition } from './comment-store.js';
import { Composer } from './Composer.js';
import { frameCode } from './frame-label.js';
import { PinNumber, STATUS_LABEL } from './parts.js';
import { ThreadPopover } from './ThreadPopover.js';
import { pinVisible, type StatusFilter } from './threads.js';
import { useCommentsState } from './useComments.js';

type Screen = { x: number; y: number; width: number; height: number };

/** Ghim luôn 24 px: chỉ dịch tâm ghim về điểm neo (làm tròn về điểm ảnh màn hình), không co theo zoom. */
const placePin = (element: HTMLElement, at: Screen) => {
  element.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)`;
};
const placeTag = (element: HTMLElement, at: Screen) => {
  element.style.transform = `translate(${Math.round(at.x) + 20}px, ${Math.round(at.y) - 10}px)`;
};

/** Điểm neo của ghim trong toạ độ thế giới: gốc frame cộng vị trí trong frame (iframe đặt ở góc frame, không co giãn). */
const worldOf = (frame: FrameInfo, point: { x: number; y: number }) => ({ x: frame.x + point.x, y: frame.y + point.y });

interface PinProps {
  camera: CameraStore;
  comment: Comment;
  frame: FrameInfo;
  position: PinPosition;
  number: number;
  open: boolean;
  onOpen: (id: string) => void;
}

const Pin = memo(function Pin({ camera, comment, frame, position, number, open, onOpen }: PinProps) {
  const pin = useRef<HTMLButtonElement>(null);
  const tag = useRef<HTMLSpanElement>(null);
  const { x, y } = worldOf(frame, position.point);
  const at = useMemo(() => ({ x, y, width: 0, height: 0 }), [x, y]);
  useScreenRect(camera, pin, at, placePin);
  useScreenRect(camera, tag, position.changed ? at : undefined, placeTag);
  return (
    <>
      <button
        ref={pin}
        type="button"
        className={`pin${comment.status === 'closed' ? ' pin--closed' : ''}${position.changed ? ' pin--orphan' : ''}`}
        data-testid="comment-pin"
        data-pin={comment.id}
        data-status={comment.status}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={vi.comments.pinAria(number, STATUS_LABEL[comment.status], position.changed ? vi.comments.anchorChanged : comment.anchor.node)}
        style={{ left: 0, top: 0 }}
        onClick={(event) => {
          event.stopPropagation();
          onOpen(comment.id);
        }}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        <PinNumber number={number} status={comment.status} />
      </button>
      {position.changed && (
        <span ref={tag} className="pin-tag" data-testid="pin-changed" style={{ left: 0, top: 0 }}>
          <Icon name="unlink" size={12} />
          {vi.comments.anchorChanged}
        </span>
      )}
    </>
  );
});

export interface Draft {
  /** Đổi mỗi lần bấm ghim mới: ô soạn dựng lại, nội dung cũ không kéo sang. */
  key: number;
  frame: string;
  anchor: Anchor;
}

export interface CommentOverlayProps {
  camera: CameraStore;
  /** Frame của page đang xem. */
  frames: readonly FrameInfo[];
  comments: CommentStore;
  workspace: string;
  project: string;
  statusFilter: StatusFilter;
  openId: string | null;
  draft: Draft | null;
  onOpen: (id: string) => void;
  /** Ẩn popover thread (Esc, nút Ẩn). */
  onHide: () => void;
  onCancelDraft: () => void;
  onSend: (draft: Draft, body: string) => Promise<void>;
}

/** Ghim, nhãn "Phần tử đã đổi", ghim tạm với ô soạn, popover thread: lớp màn hình, ghim giữ cỡ ở mọi zoom (AC25). */
export function CommentOverlay({ camera, frames, comments, workspace, project, statusFilter, openId, draft, onOpen, onHide, onCancelDraft, onSend }: CommentOverlayProps) {
  const { comments: list, pins, numbers } = useCommentsState(comments);
  const byId = useMemo(() => new Map(frames.map((frame) => [frame.id, frame])), [frames]);
  const open = openId ? list.find((comment) => comment.id === openId) : undefined;
  const openFrame = open ? byId.get(open.frame) : undefined;
  const openPin = open ? pins[open.id] : undefined;
  const draftFrame = draft ? byId.get(draft.frame) : undefined;

  return (
    <>
      {list.map((comment) => {
        const frame = byId.get(comment.frame);
        const position = pins[comment.id];
        if (!frame || !position || !pinVisible(comment, statusFilter, openId)) return null;
        return <Pin key={comment.id} camera={camera} comment={comment} frame={frame} position={position} number={numbers.get(comment.id) ?? 0} open={comment.id === openId} onOpen={onOpen} />;
      })}
      {draft && draftFrame && (
        <>
          <DraftPin camera={camera} world={worldOf(draftFrame, draft.anchor.framePoint)} node={draft.anchor.node} />
          <AnchoredPopover key={draft.key} camera={camera} world={worldOf(draftFrame, draft.anchor.framePoint)} onEscape={onCancelDraft}>
            <Composer node={draft.anchor.node} onSend={(body) => onSend(draft, body)} />
          </AnchoredPopover>
        </>
      )}
      {open && openFrame && openPin && !draft && (
        <AnchoredPopover key={open.id} camera={camera} world={worldOf(openFrame, openPin.point)} onEscape={onHide}>
          <ThreadPopover
            comment={open}
            number={numbers.get(open.id) ?? 0}
            code={frameCode(openFrame)}
            changed={openPin.changed}
            workspace={workspace}
            project={project}
            onUpdate={(next) => comments.upsert(next)}
            onHide={onHide}
          />
        </AnchoredPopover>
      )}
    </>
  );
}

function DraftPin({ camera, world, node }: { camera: CameraStore; world: { x: number; y: number }; node: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const { x, y } = world;
  const at = useMemo(() => ({ x, y, width: 0, height: 0 }), [x, y]);
  useScreenRect(camera, ref, at, placePin);
  return (
    <span ref={ref} className="pin pin--draft" role="img" aria-label={vi.comments.draftPin(node)} data-testid="draft-pin" style={{ left: 0, top: 0 }}>
      <Icon name="plus" size={12} />
    </span>
  );
}
