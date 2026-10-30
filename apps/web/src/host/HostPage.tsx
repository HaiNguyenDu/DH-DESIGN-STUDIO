import { ChevronLeft, Share2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { vi } from '../i18n/vi';
import { LanDialog } from '../lan/LanDialog';
import { LanIndicator } from '../lan/LanIndicator';
import { useLanSession } from '../lan/useLanSession';

interface HostPageProps {
  workspace: string;
  project: string;
}

/**
 * TEMPORARY host for the LAN dialog at /w/<ws>/<project>: only the 48px top bar
 * (breadcrumb, LAN indicator, Share). Replaced by the canvas top bar when merged with the program branch.
 */
export function HostPage({ workspace, project }: HostPageProps) {
  const session = useLanSession(workspace, project);
  const [open, setOpen] = useState(false);
  const [projectName, setProjectName] = useState(project);
  const shareRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/workspaces/${encodeURIComponent(workspace)}/projects/${encodeURIComponent(project)}`, {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? (res.json() as Promise<{ name?: string }>) : null))
      .then((data) => {
        if (data?.name) setProjectName(data.name);
      })
      .catch(() => {
        // Keep the slug as the visible name.
      });
    return () => controller.abort();
  }, [workspace, project]);

  const { state, remaining } = session;

  return (
    <div className="studio-root">
      <header className="topbar">
        <nav className="crumbs" aria-label={vi.host.breadcrumb}>
          <span className="crumbs__item">
            <ChevronLeft className="icon" aria-hidden />
            {workspace}
          </span>
          <span className="crumbs__sep" aria-hidden>
            /
          </span>
          <span className="crumbs__current" aria-current="page">
            {projectName}
          </span>
        </nav>
        <span className="topbar__spacer" />
        <div className="topbar__group">
          {state?.enabled && remaining !== null && (
            <LanIndicator remaining={remaining} onOpen={() => setOpen(true)} />
          )}
          <button ref={shareRef} className="btn btn--secondary" type="button" onClick={() => setOpen(true)}>
            <Share2 className="icon" aria-hidden />
            {vi.host.share}
          </button>
        </div>
      </header>
      <LanDialog
        open={open}
        onOpenChange={setOpen}
        session={session}
        projectName={projectName}
        returnFocusRef={shareRef}
      />
    </div>
  );
}
