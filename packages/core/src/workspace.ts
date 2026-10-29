import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { Slug, WorkspaceSchema, type Workspace } from '@studio/contract';
import { writeJsonAtomic } from './atomic-write.js';
import { StudioError } from './errors.js';
import { workspaceDir, workspacesDir } from './home.js';
import { slugify } from './slug.js';
import { createDirectoryStaged } from './staged-directory.js';

export interface CreateWorkspaceInput {
  home: string;
  name: string;
  /** Mặc định sinh từ `name`. */
  slug?: string;
  now?: Date;
}

/** Slug dùng được cho thư mục: chọn `slug` hoặc sinh từ `name`, kiểm theo hợp đồng. */
export function chooseSlug(name: string, slug: string | undefined, what: string): string {
  const chosen = slug ?? slugify(name);
  if (!Slug.safeParse(chosen).success) {
    throw new StudioError('INVALID_NAME', `${what} "${slug ?? name}" không cho ra slug hợp lệ (chỉ gồm a-z, 0-9 và dấu "-")`);
  }
  return chosen;
}

/** Tạo `$STUDIO_HOME/workspaces/<slug>/workspace.json` và `projects/`. Slug trùng thì báo SLUG_CONFLICT. */
export async function createWorkspace(input: CreateWorkspaceInput): Promise<Workspace> {
  const name = input.name.trim();
  const slug = chooseSlug(name, input.slug, 'Tên workspace');
  const workspace = WorkspaceSchema.parse({ schemaVersion: 1, slug, name, createdAt: (input.now ?? new Date()).toISOString() });

  await mkdir(workspacesDir(input.home), { recursive: true });
  await createDirectoryStaged(
    workspaceDir(input.home, slug),
    async (staging) => {
      await writeJsonAtomic(join(staging, 'workspace.json'), workspace);
      await mkdir(join(staging, 'projects'));
    },
    () => new StudioError('SLUG_CONFLICT', `Workspace "${slug}" đã tồn tại`),
  );
  return workspace;
}
