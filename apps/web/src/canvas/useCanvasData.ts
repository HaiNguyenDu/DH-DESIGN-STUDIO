import { useCallback, useEffect, useRef, useState } from 'react';
import type { CanvasResponse } from '@studio/contract';
import { ApiError, api } from '../api/client.js';

export type CanvasLoad =
  | { state: 'loading' }
  | { state: 'ready'; canvas: CanvasResponse }
  | { state: 'error'; status: number; message: string };

/** Tải canvas của project theo theme app đang xem. Lỗi tải lại giữ dữ liệu cũ (mất kết nối vẫn xem được). */
export function useCanvasData(workspace: string, project: string, theme: string | undefined): { load: CanvasLoad; reload: () => void } {
  const [load, setLoad] = useState<CanvasLoad>({ state: 'loading' });
  const key = `${workspace}/${project}`;
  const current = useRef(key);
  current.current = key;

  const reload = useCallback(() => {
    api.getCanvas(workspace, project, theme).then(
      (canvas) => current.current === key && setLoad({ state: 'ready', canvas }),
      (error: unknown) => {
        if (current.current !== key) return;
        setLoad((previous) =>
          previous.state === 'ready' ? previous : { state: 'error', status: error instanceof ApiError ? error.status : 0, message: error instanceof Error ? error.message : '' },
        );
      },
    );
  }, [workspace, project, theme, key]);

  useEffect(() => {
    reload();
  }, [reload]);
  return { load, reload };
}
