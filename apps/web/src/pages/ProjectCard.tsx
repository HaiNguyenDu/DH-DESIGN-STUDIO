import { useState } from 'react';
import type { ProjectSummary } from '@studio/contract';
import { relativeTime } from '../api/relative-time.js';
import { vi } from '../i18n/vi.js';
import { navigate, projectPath } from '../router.js';
import { Icon } from '../shell/Icon.js';
import { CopyButton } from './CopyButton.js';
import { useCover } from './useCover.js';

const PLATFORM_LABEL: Record<string, string> = { android: 'Android', ios: 'iOS' };

interface ProjectCardProps {
  workspace: string;
  project: ProjectSummary;
  menuOpen: boolean;
  onContextMenu: (project: ProjectSummary, x: number, y: number) => void;
}

/** Hiện đường dẫn có cắt ở giữa: đầu thư mục và tên file luôn thấy. */
function SplitPath({ path }: { path: string }) {
  const index = path.lastIndexOf('/') + 1;
  return (
    <span className="path__text mono midtrunc">
      <span className="midtrunc__start">{path.slice(0, index)}</span>
      <span className="midtrunc__end">{path.slice(index)}</span>
    </span>
  );
}

export function ProjectCard({ workspace, project, menuOpen, onContextMenu }: ProjectCardProps) {
  const unreadable = project.unreadable;
  const shots = useCover(workspace, project.slug, project.coverFrame, !unreadable, project.updatedAt);
  const [broken, setBroken] = useState<Set<string>>(new Set());

  if (unreadable) {
    const file = `${project.path}/project.json`;
    const issue = project.errors.find((error) => error.file === 'project.json');
    return (
      <div className="pcard pcard--error" role="group" aria-label={vi.home.errorCard(project.slug)}>
        <div className="pcard__cover">
          <Icon name="file-warning" size={20} />
          <span>{vi.home.errorCover}</span>
        </div>
        <div className="pcard__body">
          <span className="pcard__name text-subhead">{project.slug}</span>
          <span className="path has-tip">
            <SplitPath path={file} />
            <CopyButton text={file} label={vi.home.copyPath} doneLabel={vi.home.copied} />
            <span className="tooltip mono" role="tooltip">{file}</span>
          </span>
          {issue && <span className="pcard__meta mono">{issue.path ? `${issue.path}: ` : ''}{issue.message}</span>}
        </div>
      </div>
    );
  }

  const updated = relativeTime(project.updatedAt);
  const href = projectPath(workspace, project.slug);
  const platforms = project.platforms.map((platform) => PLATFORM_LABEL[platform] ?? platform).join(', ');
  return (
    <a
      className={`pcard${menuOpen ? ' is-menu-open' : ''}`}
      href={href}
      aria-label={vi.home.cardAria(project.name, project.screenCount, updated)}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
        event.preventDefault();
        navigate(href);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        onContextMenu(project, event.clientX, event.clientY);
      }}
    >
      <div className="pcard__cover">
        {(shots ?? []).filter((shot) => !broken.has(shot.url)).map((shot) => (
          <div className="pcard__shot" key={shot.frame}>
            <img src={shot.url} alt="" loading="lazy" onError={() => setBroken((set) => new Set(set).add(shot.url))} />
          </div>
        ))}
      </div>
      <div className="pcard__body">
        <span className="pcard__name text-subhead">{project.name}</span>
        <span className="pcard__meta">
          {platforms}
          <span aria-hidden="true">·</span>
          {vi.home.screens(project.screenCount)}
          <span aria-hidden="true">·</span>
          {updated}
        </span>
        <span className="pcard__flags">
          {project.openComments > 0 && (
            <span className="meta-count meta-count--comment" aria-label={vi.home.commentsOpen(project.openComments)}>
              <Icon name="msg" size={12} />
              {project.openComments}
            </span>
          )}
          {project.blockingErrors > 0 && (
            <span className="meta-count meta-count--error" aria-label={vi.home.blockingErrors(project.blockingErrors)}>
              <Icon name="alert" size={12} />
              {project.blockingErrors}
            </span>
          )}
        </span>
      </div>
    </a>
  );
}

export function ProjectCardSkeleton() {
  return (
    <div className="pcard pcard--loading" aria-hidden="true">
      <div className="pcard__cover">
        <span className="skeleton" style={{ width: '100%', height: '100%', borderRadius: 0 }} />
      </div>
      <div className="pcard__body">
        <span className="skeleton skeleton--line" style={{ width: 160 }} />
        <span className="skeleton skeleton--line-sm" style={{ width: 96 }} />
        <span className="skeleton" style={{ width: 72, height: 20, borderRadius: 'var(--radius-full)' }} />
      </div>
    </div>
  );
}
