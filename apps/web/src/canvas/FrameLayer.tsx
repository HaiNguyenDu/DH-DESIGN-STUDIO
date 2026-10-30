import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { appMessage, type RuntimeMessage } from '@studio/contract/runtime-messages';
import type { SnapshotLevelName } from '@studio/contract';
import { snapshotUrl } from '../api/client.js';
import { vi } from '../i18n/vi.js';
import type { CommentStore } from '../comments/comment-store.js';
import { Icon } from '../shell/Icon.js';
import type { ViolationStore } from '../checks/violation-store.js';
import type { InspectStore } from '../inspect/inspect-store.js';
import type { FrameInfo } from './frame-info.js';
import { frameUrl } from './frame-origin.js';
import { forwardedInput, frameToWindow, type ForwardedInput } from './forward.js';
import type { FrameMode } from './lod.js';
import type { CanvasMode } from './modes.js';
import { useRuntimeMessages } from './useRuntimeMessages.js';

interface FrameLayerProps {
  workspace: string;
  project: string;
  frames: readonly FrameInfo[];
  modes: ReadonlyMap<string, FrameMode>;
  /** Mức ảnh chụp theo zoom × devicePixelRatio. */
  level: SnapshotLevelName;
  /** Phiên bản của ảnh chụp đang hiện (đổi khi server báo `frame.snapshot`). */
  imageVersions: Readonly<Record<string, string>>;
  snapshotTicks: Readonly<Record<string, number>>;
  /** Phiên bản của file nguồn (đổi khi server báo `frame.changed`); iframe nạp lại theo phiên bản. */
  liveVersions: Readonly<Record<string, string>>;
  appTheme: string;
  origin: string;
  mode: CanvasMode;
  inspect: InspectStore;
  comments: CommentStore;
  violations: ViolationStore;
  /** Wheel, gesture và phím mà runtime chuyển tiếp từ iframe, đã đổi sang toạ độ cửa sổ. */
  onForward: (input: ForwardedInput) => void;
  /** Bấm ở chế độ Góp ý: node gần nhất có `data-node` và điểm bấm (toạ độ frame). */
  onAnchorHit: (frame: string, hit: AnchorHit) => void;
}

export type AnchorHit = Extract<RuntimeMessage, { type: 'anchor-hit' }>;

interface SlotProps {
  frame: FrameInfo;
  mode: FrameMode;
  level: SnapshotLevelName;
  /** Đổi mỗi khi server báo `frame.snapshot` của frame này: ảnh chưa có lúc trước được thử lại. */
  snapshotTick: number;
  workspace: string;
  project: string;
  imageVersion: string | null;
  liveVersion: string | null;
  appTheme: string;
  origin: string;
  canvasMode: CanvasMode;
  inspect: InspectStore;
  comments: CommentStore;
  violations: ViolationStore;
  onForward: (input: ForwardedInput) => void;
  onAnchorHit: (frame: string, hit: AnchorHit) => void;
}

/** Iframe thật, nằm ẩn chồng lên ảnh chụp cho tới khi runtime báo `ready` (font và ảnh đã tải): không nhấp nháy, không lệch. */
function LiveFrame({ frame, src, appTheme, origin, mode, inspect, comments, violations, onReady, onForward, onAnchorHit }: { frame: FrameInfo; src: string; appTheme: string; origin: string; mode: CanvasMode; inspect: InspectStore; comments: CommentStore; violations: ViolationStore; onReady: (ready: boolean) => void; onForward: (input: ForwardedInput) => void; onAnchorHit: (frame: string, hit: AnchorHit) => void }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const readyRef = useRef(onReady);
  readyRef.current = onReady;

  useEffect(() => {
    setReady(false);
    readyRef.current(false);
    comments.suspend(frame.id);
    violations.suspend(frame.id);
  }, [src, comments, violations, frame.id]);

  useRuntimeMessages(ref, origin, (message) => {
    if (message.type === 'ready') {
      setReady(true);
      readyRef.current(true);
      inspect.refresh(frame.id); // frame nạp lại: rect và style của phần tử đang chọn có thể đã đổi
      comments.refresh(frame.id); // vị trí ghim theo DOM của phiên bản mới
      violations.refresh(frame.id); // hộp của phần tử vi phạm theo DOM của phiên bản mới
      return;
    }
    inspect.receive(frame.id, message);
    comments.receive(frame.id, message);
    violations.receive(frame.id, message);
    if (message.type === 'anchor-hit') onAnchorHit(frame.id, message);
    const box = ref.current?.getBoundingClientRect();
    const input = box && forwardedInput(message, (point) => frameToWindow({ left: box.left, top: box.top, width: box.width, frameWidth: frame.width }, point));
    if (input) onForward(input);
  });

  // Inspect gửi lệnh (chọn cha, con, hỏi lại phần tử) xuống runtime của iframe này.
  useEffect(
    () => inspect.attach(frame.id, (message) => ref.current?.contentWindow?.postMessage(message, origin)),
    [inspect, frame.id, origin],
  );

  // Góp ý hỏi runtime vị trí của các neo qua đường này; gỡ iframe thì ghim về vị trí của server.
  useEffect(
    () => comments.attach(frame.id, (message) => ref.current?.contentWindow?.postMessage(message, origin)),
    [comments, frame.id, origin],
  );

  // Viền vi phạm hỏi runtime hộp của phần tử qua đường này.
  useEffect(
    () => violations.attach(frame.id, (message) => ref.current?.contentWindow?.postMessage(message, origin)),
    [violations, frame.id, origin],
  );

  // Đổi theme app không nạp lại iframe: báo cho runtime, rồi hỏi lại hộp của phần tử vi phạm (bố cục có thể đổi theo theme).
  useEffect(() => {
    if (!ready) return;
    ref.current?.contentWindow?.postMessage(appMessage('set-theme', { theme: appTheme === 'dark' ? 'dark' : 'light' }), origin);
    violations.requery(frame.id);
  }, [appTheme, origin, ready, violations, frame.id]);

  // Chế độ chỉ có tác dụng khi runtime đã sẵn sàng; runtime mới ready luôn nhận lại chế độ hiện tại.
  useEffect(() => {
    if (ready) ref.current?.contentWindow?.postMessage(appMessage('set-mode', { mode }), origin);
  }, [mode, origin, ready]);

  return (
    <iframe
      ref={ref}
      className={ready ? 'is-ready' : undefined}
      src={src}
      title={frame.title}
      sandbox="allow-scripts allow-same-origin"
      tabIndex={-1}
      style={{ width: frame.width, height: frame.height, opacity: ready ? 1 : 0 }}
    />
  );
}

interface ShownImage {
  src: string | null;
  failed: boolean;
}

/**
 * Ảnh đang hiện: đổi mức hay phiên bản thì giữ ảnh cũ cho tới khi ảnh mới decode xong, khung không bao giờ trống.
 * Ảnh mới chưa có (server chưa chụp xong) thì giữ ảnh cũ và thử lại khi `retry` đổi (có `frame.snapshot` mới).
 */
function useShownImage(target: string | null, enabled: boolean, retry: number): ShownImage & { onError: () => void } {
  const [shown, setShown] = useState<ShownImage>({ src: target, failed: false });
  useEffect(() => {
    if (target === null || !enabled) {
      setShown({ src: target, failed: false });
      return;
    }
    let cancelled = false;
    const probe = new Image();
    probe.src = target;
    probe.decode().then(
      () => !cancelled && setShown({ src: target, failed: false }),
      () => !cancelled && setShown((current) => (current.src !== null && !current.failed ? current : { src: target, failed: true })),
    );
    return () => {
      cancelled = true;
    };
  }, [target, enabled, retry]);
  const onError = useCallback(() => setShown((current) => ({ ...current, failed: true })), []);
  return { ...shown, onError };
}

const FrameSlot = memo(function FrameSlot({ frame, mode, level, snapshotTick, workspace, project, imageVersion, liveVersion, appTheme, origin, canvasMode, inspect, comments, violations, onForward, onAnchorHit }: SlotProps) {
  const wantLive = mode === 'live';
  const target = imageVersion === null ? null : snapshotUrl(workspace, project, frame.id, imageVersion, appTheme, level);
  const shown = useShownImage(target, mode !== 'placeholder', snapshotTick);
  const [liveReady, setLiveReady] = useState(false);
  // Iframe còn trong DOM: vào `live` thì gắn ngay, rời `live` thì chỉ gỡ khi ảnh đã decode xong.
  const [iframeOn, setIframeOn] = useState(wantLive);
  const image = useRef<HTMLImageElement>(null);
  if (wantLive && !iframeOn) setIframeOn(true);

  useEffect(() => {
    if (wantLive || !iframeOn) return;
    let cancelled = false;
    const release = () => {
      setIframeOn(false);
      setLiveReady(false);
    };
    const element = image.current;
    if (!element) {
      release();
      return;
    }
    const afterPaint = () => requestAnimationFrame(() => !cancelled && release());
    element.decode().then(afterPaint, afterPaint);
    return () => {
      cancelled = true;
    };
  }, [wantLive, iframeOn, shown.src]);

  const style = { left: frame.x, top: frame.y, width: frame.width, height: frame.height };
  const common = { 'data-frame': frame.id, style };

  if (frame.error) {
    return (
      <div className="frame-slot frame-slot--error" {...common}>
        <Icon name="alert" size={20} />
        <span>{vi.canvas.renderError}</span>
        <span className="mono">{frame.error.code}</span>
        <span className="mono" style={{ maxWidth: '90%', overflowWrap: 'anywhere', textAlign: 'center' }}>{frame.error.file}</span>
      </div>
    );
  }
  if (mode === 'placeholder') return <div className="frame-slot frame-slot--loading" {...common} />;

  const hasImage = shown.src !== null && !shown.failed;
  // Ảnh chỉ gỡ khi runtime báo ready.
  const showImage = hasImage && !(wantLive && liveReady);
  const size = { width: frame.width, height: frame.height };
  return (
    <div className="frame-slot" {...common}>
      {showImage && <img ref={image} src={shown.src ?? undefined} alt="" draggable={false} style={size} onError={shown.onError} />}
      {!hasImage && !wantLive && <div className="frame-slot--loading" style={{ position: 'absolute', inset: 0 }} />}
      {iframeOn && (
        <LiveFrame frame={frame} src={frameUrl(origin, workspace, project, frame.file, appTheme, liveVersion)} appTheme={appTheme} origin={origin} mode={canvasMode} inspect={inspect} comments={comments} violations={violations} onReady={setLiveReady} onForward={onForward} onAnchorHit={onAnchorHit} />
      )}
    </div>
  );
});

/** Nội dung của `world`: mọi frame ở toạ độ thế giới. Ngoài vùng nhìn chỉ có khung giữ chỗ (docs/04 mục 3.3). */
export function FrameLayer({ workspace, project, frames, modes, level, imageVersions, snapshotTicks, liveVersions, appTheme, origin, mode, inspect, comments, violations, onForward, onAnchorHit }: FrameLayerProps) {
  return (
    <>
      {frames.map((frame) => (
        <FrameSlot
          key={frame.id}
          frame={frame}
          mode={modes.get(frame.id) ?? 'placeholder'}
          level={level}
          snapshotTick={snapshotTicks[frame.id] ?? 0}
          workspace={workspace}
          project={project}
          imageVersion={imageVersions[frame.id] ?? frame.version}
          liveVersion={liveVersions[frame.id] ?? frame.version}
          appTheme={appTheme}
          origin={origin}
          canvasMode={mode}
          inspect={inspect}
          comments={comments}
          violations={violations}
          onForward={onForward}
          onAnchorHit={onAnchorHit}
        />
      ))}
    </>
  );
}
