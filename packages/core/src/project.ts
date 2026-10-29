import { mkdir, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { ProjectSchema, type Project } from '@studio/contract';
import { writeFileAtomic, writeJsonAtomic } from './atomic-write.js';
import { StudioError } from './errors.js';
import { projectDir, workspaceDir } from './home.js';
import { createDirectoryStaged } from './staged-directory.js';
import { BASE_CSS } from './templates/base-css.js';
import { starterTokenFiles } from './templates/tokens.js';
import { writeProjectTokens } from './tokens-files.js';
import { newUlid } from './ulid.js';
import { chooseSlug } from './workspace.js';

export interface CreateProjectInput {
  home: string;
  workspace: string;
  name: string;
  /** Mặc định sinh từ `name`. */
  slug?: string;
  platforms?: Project['platforms'];
  devices?: Project['devices'];
  defaultDevice?: Project['defaultDevice'];
  contentLanguage?: string;
  themes?: Project['themes'];
  sections?: Project['sections'];
  coverFrame?: Project['coverFrame'];
  now?: Date;
}

const GITIGNORE = '.studio/\nexports/\n';

/** Ghi bộ khung của một project vào thư mục đã có: project.json, token mẫu, tokens.css đã build, base.css, .gitignore. */
export async function writeProjectScaffold(dir: string, project: Project): Promise<void> {
  await writeJsonAtomic(join(dir, 'project.json'), project);
  for (const file of starterTokenFiles(project.themes)) {
    await mkdir(dirname(join(dir, file.path)), { recursive: true });
    await writeJsonAtomic(join(dir, file.path), file.data);
  }
  await writeProjectTokens(dir);
  await writeFileAtomic(join(dir, 'system', 'base.css'), BASE_CSS);
  await writeFileAtomic(join(dir, '.gitignore'), GITIGNORE);
}

/** Dựng và kiểm một project mới theo hợp đồng (id, thời điểm, mặc định cho nền tảng, thiết bị, ngôn ngữ, themes). */
export function newProject(input: Omit<CreateProjectInput, 'home'>): Project {
  const name = input.name.trim();
  const slug = chooseSlug(name, input.slug, 'Tên project');
  const now = input.now ?? new Date();
  const at = now.toISOString();
  const devices = input.devices ?? ['android-medium'];
  return ProjectSchema.parse({
    schemaVersion: 1,
    id: newUlid(now.getTime()),
    slug,
    name,
    workspace: input.workspace,
    status: 'active',
    platforms: input.platforms ?? ['android'],
    devices,
    defaultDevice: input.defaultDevice ?? devices[0],
    contentLanguage: input.contentLanguage ?? 'vi',
    themes: input.themes ?? ['light', 'dark'],
    sections: input.sections ?? [],
    ...(input.coverFrame && { coverFrame: input.coverFrame }),
    createdAt: at,
    updatedAt: at,
  });
}

/**
 * Tạo `workspaces/<workspace>/projects/<slug>/` gồm project.json, token mẫu theo themes (resolver nhiều file),
 * system/tokens.css đã build, system/base.css và .gitignore. Slug trùng thì báo SLUG_CONFLICT.
 */
export async function createProject(input: CreateProjectInput): Promise<Project> {
  const project = newProject(input);
  const slug = project.slug;

  const isDirectory = await stat(workspaceDir(input.home, project.workspace)).then((s) => s.isDirectory(), () => false);
  if (!isDirectory) throw new StudioError('WORKSPACE_NOT_FOUND', `Workspace "${project.workspace}" chưa tồn tại`);

  await createDirectoryStaged(
    projectDir(input.home, project.workspace, slug),
    (staging) => writeProjectScaffold(staging, project),
    () => new StudioError('SLUG_CONFLICT', `Project "${slug}" đã tồn tại trong workspace "${project.workspace}"`),
  );
  return project;
}
