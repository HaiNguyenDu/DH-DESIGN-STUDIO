import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ProjectSummary, WorkspaceSummary } from '@studio/contract';
import { api } from '../api/client.js';
import { vi } from '../i18n/vi.js';
import type { PaletteItem } from '../palette/filter.js';
import { usePaletteItems } from '../palette/PaletteProvider.js';
import { homePath, navigate, projectPath } from '../router.js';
import { ConnectionBar } from '../shell/ConnectionBar.js';
import { Icon } from '../shell/Icon.js';
import { Segmented } from '../shell/Segmented.js';
import { Topbar } from '../shell/Topbar.js';
import { useDismiss } from '../shell/useDismiss.js';
import { useStudioTheme } from '../theme/StudioThemeProvider.js';
import { ContextMenu, type ContextAction } from './ContextMenu.js';
import { CopyButton } from './CopyButton.js';
import { CreateWorkspacePage } from './CreateWorkspacePage.js';
import { NewProjectDialog } from './NewProjectDialog.js';
import { ProjectCard, ProjectCardSkeleton } from './ProjectCard.js';
import { CoverDialog, RenameDialog } from './ProjectEditDialogs.js';
import { visibleProjects, type SortKey } from './sort.js';
import { useProjects, useWorkspaces } from './useHomeData.js';

type Dialogs = { kind: 'new' } | { kind: 'rename'; project: ProjectSummary } | { kind: 'cover'; project: ProjectSummary } | null;
type StatusFilter = 'active' | 'archived';

const SORTS: Array<{ key: SortKey; label: string }> = [
  { key: 'recent', label: vi.home.sortRecent },
  { key: 'name', label: vi.home.sortName },
  { key: 'screens', label: vi.home.sortScreens },
];

/** Trang chủ: bước tạo workspace lần đầu, hoặc danh sách workspace và lưới project. */
export function HomePage({ workspace: requested }: { workspace: string | null }) {
  const { load: workspaces, reload: reloadWorkspaces } = useWorkspaces();
  const [creating, setCreating] = useState(false);

  const list = workspaces.state === 'ready' ? workspaces.data : null;
  const current = list ? (list.find((item) => item.slug === requested)?.slug ?? list[0]?.slug ?? null) : null;

  useEffect(() => {
    if (current && current !== requested) navigate(homePath(current), { replace: true });
  }, [current, requested]);

  if (workspaces.state === 'loading') return <HomeShell workspaces={null} current={null} onAddWorkspace={() => undefined}><HomeSkeleton /></HomeShell>;
  if (workspaces.state === 'error') return <HomeShell workspaces={[]} current={null} onAddWorkspace={() => undefined}><LoadError onRetry={reloadWorkspaces} /></HomeShell>;
  if (list?.length === 0 || creating) {
    return <CreateWorkspacePage onCreated={() => { reloadWorkspaces(); setCreating(false); }} onCancel={creating && list?.length ? () => setCreating(false) : undefined} />;
  }
  return <WorkspaceHome workspaces={list ?? []} current={current as string} onAddWorkspace={() => setCreating(true)} reloadWorkspaces={reloadWorkspaces} />;
}

function HomeShell({ workspaces, current, onAddWorkspace, children }: { workspaces: WorkspaceSummary[] | null; current: string | null; onAddWorkspace: () => void; children: React.ReactNode }) {
  return (
    <div className="shell-home">
      <Topbar />
      <ConnectionBar />
      <aside className="sidebar" aria-label={vi.home.workspaces}>
        <div className="panel__header"><h2 className="panel__title">{vi.home.workspaces}</h2></div>
        {workspaces === null ? (
          <div aria-hidden="true">
            <div className="sk-row sk-nav"><span className="skeleton" style={{ width: 16, height: 16 }} /><span className="skeleton skeleton--line" style={{ width: 96 }} /></div>
            <div className="sk-row sk-nav"><span className="skeleton" style={{ width: 16, height: 16 }} /><span className="skeleton skeleton--line" style={{ width: 72 }} /></div>
          </div>
        ) : (
          workspaces.map((item) => (
            <a
              key={item.slug}
              className="nav-row"
              href={homePath(item.slug)}
              aria-current={item.slug === current ? 'page' : undefined}
              onClick={(event) => {
                event.preventDefault();
                navigate(homePath(item.slug));
              }}
            >
              <Icon name={item.slug === current ? 'folder-open' : 'folder'} />
              <span className="nav-row__name">{item.name}</span>
              <span className="nav-row__count">{item.projectCount}</span>
            </a>
          ))
        )}
        <div className="sidebar__foot">
          <button className="btn btn--ghost btn--sm" type="button" onClick={onAddWorkspace}>
            <Icon name="plus" />
            {vi.home.addWorkspace}
          </button>
        </div>
      </aside>
      <main className="page" id="main">{children}</main>
    </div>
  );
}

function HomeSkeleton() {
  return (
    <>
      <div className="page-head">
        <h1 className="page-head__title" aria-label={vi.app.loading}><span className="skeleton" style={{ width: 160, height: 24, borderRadius: 'var(--radius-sm)' }} /></h1>
        <button className="btn btn--primary" type="button" disabled aria-disabled="true"><Icon name="plus" />{vi.home.newProject}</button>
      </div>
      <div className="page-body">
        <div className="project-grid" aria-busy="true" aria-label={vi.home.loadingProjects}>
          {[0, 1, 2, 3, 4, 5].map((index) => <ProjectCardSkeleton key={index} />)}
        </div>
      </div>
    </>
  );
}

function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="empty-wrap">
      <div className="empty empty--card" role="alert">
        <span className="empty__icon"><Icon name="file-warning" size={20} /></span>
        <h2 className="empty__title">{vi.home.loadFailedTitle}</h2>
        <p className="empty__text">{vi.home.loadFailedText}</p>
        <button className="btn btn--secondary" type="button" onClick={onRetry}>{vi.home.retry}</button>
      </div>
    </div>
  );
}

function WorkspaceHome({ workspaces, current, onAddWorkspace, reloadWorkspaces }: { workspaces: WorkspaceSummary[]; current: string; onAddWorkspace: () => void; reloadWorkspaces: () => void }) {
  const { load, reload } = useProjects(current);
  const [status, setStatus] = useState<StatusFilter>('active');
  const [sort, setSort] = useState<SortKey>('recent');
  const [sortOpen, setSortOpen] = useState(false);
  const [dialog, setDialog] = useState<Dialogs>(null);
  const [menu, setMenu] = useState<{ project: ProjectSummary; x: number; y: number } | null>(null);
  const sortRef = useRef<HTMLDivElement>(null);
  const studioTheme = useStudioTheme();
  useDismiss(sortRef, sortOpen, () => setSortOpen(false));

  const workspace = workspaces.find((item) => item.slug === current);
  const projects = load.state === 'ready' ? load.data : null;
  const shown = useMemo(() => (projects ? visibleProjects(projects, status, sort) : []), [projects, status, sort]);

  const refresh = useCallback(() => {
    reload();
    reloadWorkspaces();
  }, [reload, reloadWorkspaces]);

  const paletteItems = useMemo<PaletteItem[]>(
    () => [
      ...(projects ?? [])
        .filter((project) => !project.unreadable)
        .map((project): PaletteItem => ({ id: `project-${project.slug}`, group: 'projects', name: project.name, meta: workspace?.name, run: () => navigate(projectPath(current, project.slug)) })),
      { id: 'cmd-new-project', group: 'commands', name: vi.home.newProject, run: () => setDialog({ kind: 'new' }) },
      { id: 'cmd-studio-theme', group: 'commands', name: vi.palette.toggleStudioTheme, run: studioTheme.toggle },
    ],
    [projects, workspace, current, studioTheme.toggle],
  );
  usePaletteItems(paletteItems);

  const onMenuAction = async (action: ContextAction) => {
    const target = menu?.project;
    setMenu(null);
    if (!target) return;
    if (action === 'open') navigate(projectPath(current, target.slug));
    else if (action === 'rename') setDialog({ kind: 'rename', project: target });
    else if (action === 'cover') setDialog({ kind: 'cover', project: target });
    else if (action === 'copy-path') await navigator.clipboard.writeText(`${target.path}/project.json`).catch(() => undefined);
    else {
      await api.patchProject(current, target.slug, { status: action === 'archive' ? 'archived' : 'active' }).catch(() => undefined);
      refresh();
    }
  };

  return (
    <HomeShell workspaces={workspaces} current={current} onAddWorkspace={onAddWorkspace}>
      {load.state === 'loading' ? (
        <HomeSkeleton />
      ) : load.state === 'error' ? (
        <>
          <div className="page-head"><h1 className="page-head__title">{workspace?.name}</h1></div>
          <LoadError onRetry={reload} />
        </>
      ) : (
        <>
          <div className="page-head">
            <h1 className="page-head__title">{workspace?.name}</h1>
            <button className="btn btn--primary" type="button" onClick={() => setDialog({ kind: 'new' })}>
              <Icon name="plus" />
              {vi.home.newProject}
            </button>
          </div>
          <div className="page-toolbar">
            <Segmented
              label={vi.home.filterLabel}
              value={status}
              onChange={setStatus}
              options={[
                { value: 'active', label: vi.home.filterActive },
                { value: 'archived', label: vi.home.filterArchived },
              ]}
            />
            <div className="sort" ref={sortRef}>
              <button className="btn btn--ghost" type="button" aria-haspopup="menu" aria-expanded={sortOpen} onClick={() => setSortOpen((open) => !open)}>
                <Icon name="sort" />
                {vi.home.sort}
              </button>
              {sortOpen && (
                <div className="menu pop-menu" role="menu" aria-label={vi.home.sortMenu}>
                  {SORTS.map((item) => (
                    <button
                      key={item.key}
                      className="menu__item"
                      role="menuitemradio"
                      aria-checked={sort === item.key}
                      type="button"
                      onClick={() => {
                        setSort(item.key);
                        setSortOpen(false);
                      }}
                    >
                      <span className="check-slot">{sort === item.key && <Icon name="check" />}</span>
                      <span className="menu__label">{item.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="page-body">
            {shown.length === 0 ? (
              <div className="empty-wrap">
                <div className="empty">
                  <span className="empty__icon"><Icon name="folder-open" size={20} /></span>
                  <h2 className="empty__title">{status === 'active' ? vi.home.emptyTitle : vi.home.emptyArchivedTitle}</h2>
                  {status === 'active' && (
                    <>
                      <p className="empty__text">{vi.home.emptyText}</p>
                      <div className="command">
                        <span className="command__text">{vi.home.emptyCommand(current)}</span>
                        <CopyButton text={vi.home.emptyCommand(current)} label={vi.home.copy} doneLabel={vi.home.copied} withText />
                      </div>
                    </>
                  )}
                </div>
              </div>
            ) : (
              <div className="project-grid">
                {shown.map((project) => (
                  <ProjectCard
                    key={project.slug}
                    workspace={current}
                    project={project}
                    menuOpen={menu?.project.slug === project.slug}
                    onContextMenu={(target, x, y) => setMenu({ project: target, x, y })}
                  />
                ))}
              </div>
            )}
          </div>
        </>
      )}
      {menu && <ContextMenu project={menu.project} x={menu.x} y={menu.y} onAction={(action) => void onMenuAction(action)} onClose={() => setMenu(null)} />}
      {dialog?.kind === 'new' && <NewProjectDialog workspaces={workspaces} workspace={current} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'rename' && <RenameDialog workspace={current} project={dialog.project} onClose={() => setDialog(null)} onDone={refresh} />}
      {dialog?.kind === 'cover' && <CoverDialog workspace={current} project={dialog.project} onClose={() => setDialog(null)} onDone={refresh} />}
    </HomeShell>
  );
}
