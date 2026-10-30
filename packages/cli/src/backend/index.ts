import type { CommandContext } from '../io.js';
import type { ProjectRef } from '../args.js';
import { LocalBackend } from './local.js';
import { RemoteBackend } from './remote.js';
import { findServer } from './server.js';
import type { ProjectBackend } from './types.js';

export type { CheckOutcome, ProjectBackend, ProjectInfo, SnapOutcome, StatusResult, Theme } from './types.js';

/** Server đang chạy thì gọi REST, không thì chạy cục bộ (AC23). */
export async function openBackend(ctx: CommandContext, ref: ProjectRef): Promise<ProjectBackend> {
  const server = await findServer(ctx.home);
  return server ? new RemoteBackend(server, ref) : LocalBackend.open(ctx.home, ref, ctx.io);
}
