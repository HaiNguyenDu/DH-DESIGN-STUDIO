import { memo, useEffect, useRef, useState } from 'react';
import { snapshotUrl } from '../api/client.js';
import { vi } from '../i18n/vi.js';
import { Icon } from '../shell/Icon.js';
import type { FrameInfo } from './frame-info.js';
import { frameUrl } from './frame-origin.js';
import type { FrameMode } from './lod.js';

interface FrameLayerProps {
  workspace: string;
  project: string;
  frames: readonly FrameInfo[];
  modes: ReadonlyMap<string, FrameMode>;
  /** Phiên bản của ảnh chụp đang hiện (đổi khi server báo `frame.snapshot`). */
  imageVersions: Readonly<Record<string, string>>;
  /** Phiên bản của file nguồn (đổi khi server báo `frame.changed`); iframe nạp lại theo phiên bản. */
  liveVersions: Readonly<Record<string, string>>;
  appTheme: string;
  origin: string;
}

const RUNTIME_SOURCE = 'studio-runtime';

interface SlotProps {
  frame: FrameInfo;
  mode: FrameMode;
  workspace: string;
  project: string;
  imageVersion: string | null;
  liveVersion: string | null;
  appTheme: string;
  origin: string;
}

/** Iframe thật, nằm ẩn chồng lên ảnh chụp cho tới khi runtime báo `ready` (font và ảnh đã tải): không nhấp nháy, không lệch. */
function LiveFrame({ frame, src, appTheme, origin, onReady }: { frame: FrameInfo; src: string; appTheme: string; origin: string; onReady: (ready: boolean) => void }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const readyRef = useRef(onReady);
  readyRef.current = onReady;

  useEffect(() => {
    setReady(false);
    readyRef.current(false);
  }, [src]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { source?: string; type?: string } | null;
      if (event.origin !== origin || event.source !== ref.current?.contentWindow || data?.source !== RUNTIME_SOURCE) return;
      if (data.type === 'ready') {
        setReady(true);
        readyRef.current(true);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [origin]);

  // Đổi theme app không nạp lại iframe: báo cho runtime.
  useEffect(() => {
    if (ready) ref.current?.contentWindow?.postMessage({ source: 'studio-app', version: 1, type: 'set-theme', theme: appTheme }, origin);
  }, [appTheme, origin, ready]);

  return (
    <iframe
      ref={ref}
      src={src}
      title={frame.title}
      sandbox="allow-scripts allow-same-origin"
      tabIndex={-1}
      style={{ width: frame.width, height: frame.height, opacity: ready ? 1 : 0, pointerEvents: 'none' }}
    />
  );
}

const FrameSlot = memo(function FrameSlot({ frame, mode, workspace, project, imageVersion, liveVersion, appTheme, origin }: SlotProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const [liveReady, setLiveReady] = useState(false);
  const imageKey = `${imageVersion}|${appTheme}`;
  useEffect(() => setImageFailed(false), [imageKey]);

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

  const showImage = imageVersion !== null && !imageFailed && !(mode === 'live' && liveReady);
  return (
    <div className="frame-slot" {...common}>
      {imageVersion !== null && !imageFailed && showImage && (
        <img src={snapshotUrl(workspace, project, frame.id, imageVersion, appTheme)} alt="" draggable={false} onError={() => setImageFailed(true)} />
      )}
      {(imageVersion === null || imageFailed) && mode !== 'live' && <div className="frame-slot--loading" style={{ position: 'absolute', inset: 0 }} />}
      {mode === 'live' && (
        <LiveFrame frame={frame} src={frameUrl(origin, workspace, project, frame.file, appTheme, liveVersion)} appTheme={appTheme} origin={origin} onReady={setLiveReady} />
      )}
    </div>
  );
});

/** Nội dung của `world`: mọi frame ở toạ độ thế giới. Ngoài vùng nhìn chỉ có khung giữ chỗ (docs/04 mục 3.3). */
export function FrameLayer({ workspace, project, frames, modes, imageVersions, liveVersions, appTheme, origin }: FrameLayerProps) {
  return (
    <>
      {frames.map((frame) => (
        <FrameSlot
          key={frame.id}
          frame={frame}
          mode={modes.get(frame.id) ?? 'placeholder'}
          workspace={workspace}
          project={project}
          imageVersion={imageVersions[frame.id] ?? frame.version}
          liveVersion={liveVersions[frame.id] ?? frame.version}
          appTheme={appTheme}
          origin={origin}
        />
      ))}
    </>
  );
}
