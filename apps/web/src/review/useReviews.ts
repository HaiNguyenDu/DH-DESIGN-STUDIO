import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProjectWideChecksResponse, ReviewsResponse, ServerEvent } from '@studio/contract';
import { api } from '../api/client.js';
import { useServerEvents } from '../api/connection.js';

export type ReviewsLoad = { state: 'loading' } | { state: 'ready'; data: ReviewsResponse } | { state: 'error' };

/** Vòng review của project qua `GET reviews`; `review.updated` và kết nối lại thì tải lại. Lỗi tải lại giữ dữ liệu cũ. */
export function useReviews(workspace: string, project: string): ReviewsLoad {
  const [load, setLoad] = useState<ReviewsLoad>({ state: 'loading' });
  const ref = `${workspace}/${project}`;
  const current = useRef(ref);
  current.current = ref;

  const reload = useCallback(() => {
    api.listReviews(workspace, project).then(
      (data) => current.current === ref && setLoad({ state: 'ready', data }),
      () => current.current === ref && setLoad((previous) => (previous.state === 'ready' ? previous : { state: 'error' })),
    );
  }, [workspace, project, ref]);

  useEffect(() => {
    setLoad({ state: 'loading' });
    reload();
  }, [reload]);

  const onEvent = useCallback(
    (event: ServerEvent) => {
      if (event.event === 'review.updated' && event.data.project === ref) reload();
    },
    [ref, reload],
  );
  useServerEvents(onEvent, reload);
  return load;
}

export type ProjectWideLoad = { state: 'loading' } | { state: 'ready'; data: ProjectWideChecksResponse } | { state: 'error' };

/** Kết quả kiểm xuyên màn gần nhất qua `GET checks/project-wide`, chạy một lần khi mở trang tổng quan và sau mỗi lần kết nối lại. */
export function useProjectWideChecks(workspace: string, project: string): ProjectWideLoad {
  const [load, setLoad] = useState<ProjectWideLoad>({ state: 'loading' });
  const ref = `${workspace}/${project}`;
  const current = useRef(ref);
  current.current = ref;

  const reload = useCallback(() => {
    api.getProjectWideChecks(workspace, project).then(
      (data) => current.current === ref && setLoad({ state: 'ready', data }),
      () => current.current === ref && setLoad((previous) => (previous.state === 'ready' ? previous : { state: 'error' })),
    );
  }, [workspace, project, ref]);

  useEffect(reload, [reload]);
  const ignore = useCallback(() => undefined, []);
  useServerEvents(ignore, reload);
  return load;
}
