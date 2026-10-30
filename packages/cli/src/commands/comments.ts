import { Option, type Command } from 'commander';
import { Ulid } from '@studio/contract';
import { StudioError, computeFrameVersion, readCommentFile, replyCommentFile, type Actor } from '@studio/core';
import { parseProjectRef, refText, withJson, type ProjectRef } from '../args.js';
import { loadLocalProject } from '../backend/local-project.js';
import { CliError, EXIT_INVALID } from '../errors.js';
import type { CommandContext } from '../io.js';

const STATUSES = ['open', 'fixed', 'wontfix', 'closed'] as const;

/** Người viết của lệnh `reply` là agent: `$STUDIO_AGENT_NAME`, không có thì "agent". Nên `closed` bị `applyStatusChange` từ chối. */
const agentActor = (env: NodeJS.ProcessEnv): Actor => ({ kind: 'agent', name: env.STUDIO_AGENT_NAME?.trim() || 'agent' });

export function registerComments(program: Command, { io, home, print }: CommandContext): void {
  withJson(program.command('comments').description('Liệt kê góp ý của project'))
    .argument('<ref>', '<workspace>/<project>', parseProjectRef)
    .addOption(new Option('--status <status>', 'Chỉ lấy góp ý ở trạng thái này').choices(STATUSES))
    .option('--frame <id>', 'Chỉ lấy góp ý của một frame, ví dụ S07 hoặc S07@het-gio')
    .action(async (ref: ProjectRef, options: { status?: (typeof STATUSES)[number]; frame?: string }) => {
      const { state, frames } = await loadLocalProject(home, ref);
      if (options.frame !== undefined && !frames.some((frame) => frame.id === options.frame)) {
        throw new StudioError('FRAME_NOT_FOUND', `Không có frame "${options.frame}" trong project ${refText(ref)}`);
      }
      const comments = state
        .comments()
        .filter((comment) => (options.status === undefined || comment.status === options.status) && (options.frame === undefined || comment.frame === options.frame))
        .sort((a, b) => a.id.localeCompare(b.id));
      print({ project: refText(ref), comments });
    });

  withJson(program.command('reply').description('Trả lời một góp ý, có thể kèm đổi trạng thái (agent không đặt được closed)'))
    .argument('<ref>', '<workspace>/<project>', parseProjectRef)
    .argument('<id>', 'Mã góp ý')
    .argument('<body>', 'Nội dung trả lời')
    .addOption(new Option('--fixed', 'Đánh dấu đã sửa').conflicts('wontfix'))
    .addOption(new Option('--wontfix <reason>', 'Không sửa, kèm lý do').conflicts('fixed'))
    .action(async (ref: ProjectRef, id: string, body: string, options: { fixed?: boolean; wontfix?: string }) => {
      if (body.trim() === '') throw new CliError('INVALID_DATA', 'Nội dung trả lời không được rỗng', EXIT_INVALID);
      const { dir, frames } = await loadLocalProject(home, ref);
      const current = Ulid.safeParse(id).success ? await readCommentFile(dir, id) : undefined;
      if (!current) throw new StudioError('COMMENT_NOT_FOUND', `Không có comment "${id}" trong project ${refText(ref)}`);

      // `resolution.frameVersion` là phiên bản hiện tại của frame; frame không còn thì giữ phiên bản lúc góp ý.
      const frame = frames.find((candidate) => candidate.id === current.frame);
      const version = (frame && (await computeFrameVersion(dir, frame))) || current.frameVersion;
      const change = options.wontfix !== undefined ? { status: 'wontfix' as const, reason: options.wontfix } : options.fixed ? { status: 'fixed' as const } : undefined;
      const comment = await replyCommentFile(dir, id, body, change, () => version, agentActor(io.env));
      print({ project: refText(ref), comment });
    });
}
