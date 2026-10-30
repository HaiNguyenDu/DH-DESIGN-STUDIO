import type { CheckFinding, FrameChecks, GateBlockedError, RenderErrorRecord, Screen } from '@studio/contract';

type Waiver = Screen['waivers'][number];
type Theme = CheckFinding['theme'];

/** Node gốc của frame: mã màn cho frame màn hình và trạng thái (`S07@het-gio` → `S07`), mã frame cho Design System. */
export const rootNodeOf = (frame: string): string => (frame.startsWith('DS-') ? frame : (frame.split('@')[0] as string));

/** Miễn trừ khớp một vi phạm theo (luật, frame, node), không phân theme. Vi phạm không có node khớp node gốc của frame. */
export const findWaiver = (waivers: readonly Waiver[], frame: string, finding: Pick<CheckFinding, 'rule' | 'node'>): Waiver | undefined =>
  waivers.find((waiver) => waiver.rule === finding.rule && waiver.frame === frame && waiver.node === (finding.node ?? rootNodeOf(frame)));

export type ChecksOutcome = { status: 'ready'; checks: FrameChecks } | { status: 'error'; error: RenderErrorRecord };

export interface GateInput {
  /** Mọi frame của màn: index và từng trạng thái. */
  frames: readonly string[];
  /** Mọi theme của project. */
  themes: readonly Theme[];
  waivers: readonly Waiver[];
  /** Kết quả kiểm của frame ở phiên bản hiện tại. Chưa có thì bên gọi kiểm trước rồi mới trả về. */
  load(frame: string, theme: Theme): Promise<ChecksOutcome>;
}

export interface GateResult {
  ok: boolean;
  blocking: GateBlockedError['blocking'];
}

/**
 * Cổng chặn dùng chung cho API và CLI (AC18): màn chỉ sang `in-review` khi mọi frame, ở mọi theme, không còn vi phạm Chặn chưa miễn trừ.
 * Frame không kiểm được (lỗi render) cũng giữ cổng lại, với `rule` là mã lỗi render, vì chưa biết frame có lỗi Chặn hay không.
 */
export async function gateReview({ frames, themes, waivers, load }: GateInput): Promise<GateResult> {
  const pairs = frames.flatMap((frame) => themes.map((theme) => ({ frame, theme })));
  const outcomes = await Promise.all(pairs.map(({ frame, theme }) => load(frame, theme)));

  const blocking: GateBlockedError['blocking'] = [];
  for (const [index, outcome] of outcomes.entries()) {
    const { frame, theme } = pairs[index] as (typeof pairs)[number];
    if (outcome.status === 'error') {
      blocking.push({ frame, rule: outcome.error.code, theme, message: outcome.error.message });
      continue;
    }
    for (const finding of outcome.checks.findings) {
      if (finding.severity !== 'block' || findWaiver(waivers, frame, finding)) continue;
      blocking.push({ frame, rule: finding.rule, theme, ...(finding.node && { node: finding.node }), message: finding.message });
    }
  }
  return { ok: blocking.length === 0, blocking };
}
