import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { Camera } from '../canvas/camera.js';
import type { CanvasHandle } from '../canvas/CanvasView.js';

interface Session {
  start: string;
  /** Camera và vùng chọn lúc mở, để trả lại khi thoát. */
  camera: Camera | null;
  selected: string | null;
  /** Phần tử đã mở Prototype (nút Chạy thử); `null` thì trả focus về canvas. */
  opener: HTMLElement | null;
}

export interface PrototypeControl {
  /** Màn bắt đầu của phiên đang mở; `null` khi lớp phủ đóng. */
  start: string | null;
  open: (start: string, opener?: HTMLElement | null) => void;
  /** Thoát: camera và vùng chọn về đúng lúc mở, focus về chỗ đã mở. */
  close: () => void;
  /** Đóng lớp phủ mà không khôi phục camera và vùng chọn (để "Mở trên canvas" tự chọn và bay). */
  dismiss: () => void;
}

/** Mở/đóng lớp phủ Prototype; lưu camera, vùng chọn và focus lúc mở để khôi phục khi thoát. */
export function usePrototype(handle: RefObject<CanvasHandle | null>, selectedId: string | null, select: (id: string | null) => void): PrototypeControl {
  const [session, setSession] = useState<Session | null>(null);
  const latest = useRef({ session, selectedId, select });
  latest.current = { session, selectedId, select };
  const focusAfter = useRef<HTMLElement | null | undefined>(undefined);

  const open = useCallback(
    (start: string, opener: HTMLElement | null = null) => {
      if (latest.current.session) return;
      setSession({ start, camera: handle.current?.camera() ?? null, selected: latest.current.selectedId, opener });
    },
    [handle],
  );

  const finish = useCallback(
    (restore: boolean) => {
      const { session: current, selectedId: selected, select: choose } = latest.current;
      if (!current) return;
      if (restore) {
        if (current.camera) handle.current?.setCamera(current.camera);
        if (selected !== current.selected) choose(current.selected);
      }
      focusAfter.current = current.opener;
      setSession(null);
    },
    [handle],
  );

  // Focus chỉ trả được sau khi lớp phủ đã gỡ khỏi DOM.
  useEffect(() => {
    if (session || focusAfter.current === undefined) return;
    const opener = focusAfter.current;
    focusAfter.current = undefined;
    if (opener?.isConnected) opener.focus();
    else handle.current?.focus();
  }, [session, handle]);

  const close = useCallback(() => finish(true), [finish]);
  const dismiss = useCallback(() => finish(false), [finish]);
  return { start: session?.start ?? null, open, close, dismiss };
}
