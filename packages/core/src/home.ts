import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export const DEFAULT_STUDIO_DIR = 'DesignStudio';

/** `$STUDIO_HOME` nếu có (cho phép `~`), không thì `~/DesignStudio`. */
export function resolveStudioHome(env: NodeJS.ProcessEnv = process.env, home: string = homedir()): string {
  const configured = env.STUDIO_HOME?.trim();
  if (!configured) return join(home, DEFAULT_STUDIO_DIR);
  if (configured === '~') return home;
  if (configured.startsWith('~/')) return join(home, configured.slice(2));
  return resolve(configured);
}

export const workspacesDir = (studioHome: string) => join(studioHome, 'workspaces');
export const workspaceDir = (studioHome: string, workspace: string) => join(workspacesDir(studioHome), workspace);
export const projectsDir = (studioHome: string, workspace: string) => join(workspaceDir(studioHome, workspace), 'projects');
export const projectDir = (studioHome: string, workspace: string, project: string) => join(projectsDir(studioHome, workspace), project);
