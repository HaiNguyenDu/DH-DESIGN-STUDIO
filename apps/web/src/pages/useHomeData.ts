import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProjectSummary, WorkspaceSummary } from '@studio/contract';
import { api } from '../api/client.js';
import { useServerEvents } from '../api/connection.js';

export type Load<T> = { state: 'loading' } | { state: 'ready'; data: T } | { state: 'error'; message: string };

const REFRESH_DEBOUNCE_MS = 100;

/** Danh sách workspace; tự tải lại khi server báo project đổi hoặc sau khi kết nối lại. */
export function useWorkspaces(): { load: Load<WorkspaceSummary[]>; reload: () => void } {
  const [load, setLoad] = useState<Load<WorkspaceSummary[]>>({ state: 'loading' });
  const reload = useCallback(() => {
    api.listWorkspaces().then(
      (data) => setLoad({ state: 'ready', data }),
      (error: Error) => setLoad((current) => (current.state === 'ready' ? current : { state: 'error', message: error.message })),
    );
  }, []);
  useEffect(reload, [reload]);
  useRefreshOnEvents(reload);
  return { load, reload };
}

/** Project của một workspace. Card mới tự hiện khi có `project.created` (kể cả project do CLI tạo). */
export function useProjects(workspace: string | null): { load: Load<ProjectSummary[]>; reload: () => void } {
  const [load, setLoad] = useState<Load<ProjectSummary[]>>({ state: 'loading' });
  const current = useRef(workspace);
  current.current = workspace;

  const reload = useCallback(() => {
    if (!workspace) return;
    api.listProjects(workspace).then(
      (data) => current.current === workspace && setLoad({ state: 'ready', data }),
      (error: Error) => current.current === workspace && setLoad((previous) => (previous.state === 'ready' ? previous : { state: 'error', message: error.message })),
    );
  }, [workspace]);

  useEffect(() => {
    setLoad({ state: 'loading' });
    reload();
  }, [reload]);
  useRefreshOnEvents(reload);
  return { load, reload };
}

function useRefreshOnEvents(reload: () => void): void {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const schedule = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(reload, REFRESH_DEBOUNCE_MS);
  }, [reload]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const onEvent = useCallback(
    (event: { event: string }) => {
      if (event.event === 'project.created' || event.event === 'project.updated' || event.event === 'project.error') schedule();
    },
    [schedule],
  );
  useServerEvents(onEvent, schedule);
}
