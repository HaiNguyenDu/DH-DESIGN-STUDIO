import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ScreenSchema, type Screen, type ScreenStatus } from '@studio/contract';
import { writeJsonAtomic } from './atomic-write.js';
import type { Actor } from './comment-rules.js';
import { StudioError } from './errors.js';
import { fileQueue } from './write-queue.js';

type Waiver = Screen['waivers'][number];

export const screenRel = (code: string) => `screens/${code}/screen.json`;

/** Bản hợp lệ của `screen.json` trên đĩa; chưa có file, đang ghi dở hay sai schema thì `undefined`. */
export async function readScreenFile(projectDir: string, code: string): Promise<Screen | undefined> {
  try {
    const parsed = ScreenSchema.safeParse(JSON.parse(await readFile(join(projectDir, screenRel(code)), 'utf8')));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

export interface ScreenUpdate {
  screen: Screen;
  /** `false` khi `change` trả `undefined`: không có gì để ghi. */
  written: boolean;
}

/**
 * Đọc `screen.json` từ đĩa, đổi, đặt `updatedAt`, ghi nguyên tử. Tuần tự theo từng màn, nên thêm miễn trừ và đổi trạng thái chạy
 * cùng lúc không đè nhau. `change` trả `undefined` để bỏ qua. `fallback` là bản dự phòng khi file trên đĩa không đọc được (index của core).
 */
export function updateScreenFile(
  projectDir: string,
  code: string,
  change: (current: Screen) => Screen | undefined,
  { now = new Date(), fallback }: { now?: Date; fallback?: () => Screen | undefined } = {},
): Promise<ScreenUpdate> {
  return fileQueue.run(join(projectDir, screenRel(code)), async () => {
    const current = (await readScreenFile(projectDir, code)) ?? fallback?.();
    if (!current) throw new StudioError('SCREEN_NOT_FOUND', `Không có màn "${code}" trong project`);
    const changed = change(current);
    if (!changed) return { screen: current, written: false };
    const next = ScreenSchema.parse({ ...changed, updatedAt: now.toISOString() });
    await writeJsonAtomic(join(projectDir, screenRel(code)), next);
    return { screen: next, written: true };
  });
}

export interface WaiverInput {
  frame: string;
  rule: string;
  node: string;
  reason: string;
}

/** Thêm miễn trừ vào `screen.json` của màn. `reason` rỗng thì `REASON_REQUIRED`. Cùng (luật, frame, node) đã có thì thay bằng bản mới. */
export async function addWaiverToScreen(
  projectDir: string,
  code: string,
  input: WaiverInput,
  actor: Actor,
  options: { now?: Date; fallback?: () => Screen | undefined } = {},
): Promise<{ screen: Screen; waiver: Waiver }> {
  const reason = input.reason.trim();
  if (!reason) throw new StudioError('REASON_REQUIRED', 'Miễn trừ cần reason không rỗng');
  const now = options.now ?? new Date();
  const waiver: Waiver = { rule: input.rule, frame: input.frame, node: input.node, reason, by: actor.name, at: now.toISOString() };
  const { screen } = await updateScreenFile(
    projectDir,
    code,
    (current) => ({
      ...current,
      waivers: [...current.waivers.filter((item) => !(item.rule === waiver.rule && item.frame === waiver.frame && item.node === waiver.node)), waiver],
    }),
    { ...options, now },
  );
  return { screen, waiver };
}

/** Ghi trạng thái mới của màn. Không kiểm cổng: bên gọi chạy `gateReview` trước khi sang `in-review`. `approved` chỉ do human. */
export async function writeScreenStatus(
  projectDir: string,
  code: string,
  status: ScreenStatus,
  actor: Actor,
  options: { now?: Date; fallback?: () => Screen | undefined } = {},
): Promise<ScreenUpdate> {
  if (status === 'approved' && actor.kind !== 'human') throw new StudioError('STATUS_FORBIDDEN', 'Chỉ human được đặt trạng thái approved');
  return updateScreenFile(projectDir, code, (current) => (current.status === status ? undefined : { ...current, status }), options);
}
