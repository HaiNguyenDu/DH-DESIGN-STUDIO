import type { ProjectSummary } from '@studio/contract';
import { describe, expect, it } from 'vitest';
import { visibleProjects } from './sort.js';

const project = (slug: string, extra: Partial<ProjectSummary> = {}): ProjectSummary => ({
  slug,
  name: slug,
  status: 'active',
  platforms: ['android'],
  themes: ['light'],
  screenCount: 1,
  openComments: 0,
  blockingErrors: 0,
  updatedAt: '2026-01-01T00:00:00.000Z',
  path: `/x/${slug}`,
  unreadable: false,
  errors: [],
  ...extra,
});

const list = [
  project('b', { name: 'Bếp', updatedAt: '2026-03-01T00:00:00.000Z', screenCount: 3 }),
  project('a', { name: 'Âm nhạc', updatedAt: '2026-02-01T00:00:00.000Z', screenCount: 9 }),
  project('c', { name: 'Cũ', status: 'archived' }),
  project('broken', { unreadable: true }),
];

describe('visibleProjects', () => {
  it('lọc theo trạng thái; project không đọc được chỉ hiện ở "Đang làm" và đứng cuối', () => {
    expect(visibleProjects(list, 'active', 'recent').map((p) => p.slug)).toEqual(['b', 'a', 'broken']);
    expect(visibleProjects(list, 'archived', 'recent').map((p) => p.slug)).toEqual(['c']);
  });

  it('sắp xếp theo sửa gần đây, tên A đến Z (có dấu), số màn', () => {
    expect(visibleProjects(list, 'active', 'name').map((p) => p.slug)).toEqual(['a', 'b', 'broken']);
    expect(visibleProjects(list, 'active', 'screens').map((p) => p.slug)).toEqual(['a', 'b', 'broken']);
  });
});
