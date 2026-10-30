import { useCallback, useEffect, useState } from 'react';

export type Route =
  | { name: 'home'; workspace: string | null }
  | { name: 'project'; workspace: string; project: string; search: URLSearchParams }
  /** Read-only prototype opened from the LAN link `/p/<ws>/<project>?token=`. */
  | { name: 'phone'; workspace: string; project: string; token: string };

export function parseRoute(pathname: string, search: string): Route {
  const segments = pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const [workspace, project] = segments;
  if (segments.length === 3 && workspace === 'p') {
    return { name: 'phone', workspace: segments[1]!, project: segments[2]!, token: new URLSearchParams(search).get('token') ?? '' };
  }
  if (workspace && project) return { name: 'project', workspace, project, search: new URLSearchParams(search) };
  return { name: 'home', workspace: workspace ?? null };
}

export const homePath = (workspace?: string | null): string => (workspace ? `/${encodeURIComponent(workspace)}` : '/');
export const projectPath = (workspace: string, project: string, search = ''): string =>
  `/${encodeURIComponent(workspace)}/${encodeURIComponent(project)}${search ? `?${search}` : ''}`;

const NAVIGATE = 'studio:navigate';

export function navigate(path: string, { replace = false } = {}): void {
  if (replace) history.replaceState(null, '', path);
  else history.pushState(null, '', path);
  window.dispatchEvent(new Event(NAVIGATE));
}

export function useRoute(): Route {
  const read = useCallback(() => parseRoute(location.pathname, location.search), []);
  const [route, setRoute] = useState<Route>(read);
  useEffect(() => {
    const update = () => setRoute(read());
    window.addEventListener('popstate', update);
    window.addEventListener(NAVIGATE, update);
    return () => {
      window.removeEventListener('popstate', update);
      window.removeEventListener(NAVIGATE, update);
    };
  }, [read]);
  return route;
}
