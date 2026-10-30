import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { ServerEvent } from '@studio/contract';
import { api } from '../api/client.js';
import { useServerEvents } from '../api/connection.js';
import { ChecksStore, type ChecksState, type FrameBadge } from './checks-store.js';

export const useChecksState = (store: ChecksStore): ChecksState => useSyncExternalStore(store.subscribe, () => store.state);

/** Chấm của một frame; chỉ vẽ lại khi chấm đổi. */
export const useFrameBadge = (store: ChecksStore, frame: string): FrameBadge | null => useSyncExternalStore(store.subscribe, () => store.badge(frame));

/**
 * Store kiểm của project, nạp qua `GET checks` và giữ mới không cần tải lại: `frame.checks`, `frame.error` (một lần kiểm vừa xong
 * hoặc lỗi), `frame.changed` (phiên bản mới, kết quả chuyển sang đang chạy) và `project.updated` (miễn trừ, trạng thái) nạp lại.
 * Nạp chồng nhau thì gộp thành một lần nạp nữa sau lần đang chạy, nên kết quả cuối luôn từ lần nạp sau sự kiện cuối.
 */
export function useChecks(workspace: string, project: string): { store: ChecksStore; reload: () => Promise<void> } {
  const store = useMemo(() => new ChecksStore(), [workspace, project]);
  const ref = `${workspace}/${project}`;
  const running = useRef(false);
  const again = useRef(false);
  const latest = useRef({ workspace, project, store });
  latest.current = { workspace, project, store };

  const load = useCallback(async () => {
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    try {
      do {
        again.current = false;
        const { workspace: ws, project: slug, store: target } = latest.current;
        try {
          const response = await api.getChecks(ws, slug);
          if (latest.current.store === target) target.setData(response);
        } catch {
          // Giữ kết quả đang có; lần sự kiện hay kết nối lại kế tiếp nạp lại.
        }
      } while (again.current);
    } finally {
      running.current = false;
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, store]);

  const onEvent = useCallback(
    (event: ServerEvent) => {
      if (!('project' in event.data) || event.data.project !== ref) return;
      if (event.event === 'frame.checks' || event.event === 'frame.error' || event.event === 'frame.changed' || event.event === 'project.updated') void load();
    },
    [ref, load],
  );
  useServerEvents(onEvent, load);
  return { store, reload: load };
}
