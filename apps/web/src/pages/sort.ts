import type { ProjectSummary } from '@studio/contract';

export type SortKey = 'recent' | 'name' | 'screens';

const collator = new Intl.Collator('vi');

const COMPARE: Record<SortKey, (a: ProjectSummary, b: ProjectSummary) => number> = {
  recent: (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
  name: (a, b) => collator.compare(a.name, b.name),
  screens: (a, b) => b.screenCount - a.screenCount,
};

/** Lọc theo trạng thái rồi sắp xếp; project không đọc được luôn đứng cuối để không chen vào giữa danh sách. */
export function visibleProjects(projects: readonly ProjectSummary[], status: 'active' | 'archived', sort: SortKey): ProjectSummary[] {
  const shown = projects.filter((project) => (status === 'active' ? project.unreadable || project.status === 'active' : !project.unreadable && project.status === 'archived'));
  return [...shown].sort((a, b) => Number(a.unreadable) - Number(b.unreadable) || COMPARE[sort](a, b) || a.slug.localeCompare(b.slug));
}
