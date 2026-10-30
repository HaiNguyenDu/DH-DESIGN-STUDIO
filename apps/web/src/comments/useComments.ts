import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { ServerEvent } from '@studio/contract';
import { api } from '../api/client.js';
import { useServerEvents } from '../api/connection.js';
import { CommentStore, type CommentsState } from './comment-store.js';

export const useCommentsState = (store: CommentStore): CommentsState => useSyncExternalStore(store.subscribe, () => store.state);

/** Số góp ý mở của một frame; chỉ vẽ lại khi số này đổi. */
export const useOpenCount = (store: CommentStore, frame: string): number => useSyncExternalStore(store.subscribe, () => store.openCount(frame));

/**
 * Store góp ý của project, nạp qua `GET comments?theme=` và giữ mới không cần tải lại: `comment.created` và
 * `comment.updated` nạp lại danh sách; `frame.snapshot` (bản đồ node của phiên bản mới đã có) nạp lại vị trí ghim.
 * Nạp chồng nhau thì gộp thành một lần nạp nữa sau lần đang chạy.
 */
export function useComments(workspace: string, project: string, theme: string): CommentStore {
  const store = useMemo(() => new CommentStore(), []);
  const ref = `${workspace}/${project}`;
  const running = useRef(false);
  const again = useRef(false);
  const latest = useRef({ workspace, project, theme });
  latest.current = { workspace, project, theme };

  const load = useCallback(async () => {
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    try {
      do {
        again.current = false;
        const { workspace: ws, project: slug, theme: current } = latest.current;
        try {
          store.setData(await api.listComments(ws, slug, current));
        } catch {
          // Giữ danh sách đang có; lần sự kiện hay kết nối lại kế tiếp nạp lại.
        }
      } while (again.current);
    } finally {
      running.current = false;
    }
  }, [store]);

  useEffect(() => {
    void load();
  }, [load, ref, theme]);

  const onEvent = useCallback(
    (event: ServerEvent) => {
      if (!('project' in event.data) || event.data.project !== ref) return;
      if (event.event === 'comment.created' || event.event === 'comment.updated' || event.event === 'project.updated') void load();
      else if (event.event === 'frame.snapshot' && event.data.theme === theme) void load();
    },
    [ref, theme, load],
  );
  useServerEvents(onEvent, load);
  return store;
}
