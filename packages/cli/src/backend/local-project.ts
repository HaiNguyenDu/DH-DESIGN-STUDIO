import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { Project } from '@studio/contract';
import { ProjectState, StudioError, listFrames, projectDir, workspaceDir, type FrameRecord } from '@studio/core';
import { CliError, EXIT_INVALID } from '../errors.js';
import type { ProjectRef } from '../args.js';

const isFile = (path: string) => stat(path).then((entry) => entry.isFile(), () => false);

/** Thư mục project; workspace hay project không có thì `WORKSPACE_NOT_FOUND` hoặc `PROJECT_NOT_FOUND`. */
export async function requireProjectDir(home: string, ref: ProjectRef): Promise<string> {
  if (!(await isFile(join(workspaceDir(home, ref.workspace), 'workspace.json')))) {
    throw new StudioError('WORKSPACE_NOT_FOUND', `Workspace "${ref.workspace}" chưa tồn tại`);
  }
  const dir = projectDir(home, ref.workspace, ref.slug);
  if (!(await isFile(join(dir, 'project.json')))) throw new StudioError('PROJECT_NOT_FOUND', `Project "${ref.workspace}/${ref.slug}" chưa tồn tại`);
  return dir;
}

export interface LocalProject {
  dir: string;
  state: ProjectState;
  project: Project;
  frames: FrameRecord[];
}

/** Đọc project từ đĩa bằng cùng `ProjectState` và `listFrames` mà server dùng, không chạy watcher hay renderer. */
export async function loadLocalProject(home: string, ref: ProjectRef): Promise<LocalProject> {
  const dir = await requireProjectDir(home, ref);
  const state = new ProjectState(ref.workspace, ref.slug, dir);
  await state.rescan();
  const project = state.project;
  if (!project) {
    const issues = state.errors().map((error) => ({ path: error.path ? `${error.file}.${error.path}` : error.file, message: error.message }));
    throw new CliError('INVALID_DATA', 'project.json không hợp lệ', EXIT_INVALID, { issues });
  }
  return { dir, state, project, frames: listFrames(state) };
}
