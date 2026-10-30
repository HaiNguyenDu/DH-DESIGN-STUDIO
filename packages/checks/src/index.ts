import { CheckFindingSchema, FrameChecksSchema, type CheckFinding, type FrameChecks } from '@studio/contract';
import type { Page } from 'playwright';
import { buildContext } from './context.js';
import { rules } from './registry.js';
import type { CheckRule, RunChecksInput } from './types.js';

export * from './devices.js';
export * from './dom.js';
export * from './registry.js';
export * from './static-css.js';
export * from './tokens.js';
export * from './types.js';

/**
 * Chạy bộ kiểm trên page đã render xong, ở đúng kích thước thiết bị và theme của `input`.
 * Luật phụ thuộc màu chạy ở mọi theme; luật còn lại chỉ chạy ở theme đầu của project, vì kết quả không đổi theo theme.
 */
export async function runChecks(page: Page, input: RunChecksInput, ruleSet: readonly CheckRule[] = rules): Promise<FrameChecks> {
  const ctx = await buildContext(page, input);
  const findings: CheckFinding[] = [];
  const colorOnly = input.colorOnly ?? !ctx.isFirstTheme;
  for (const rule of ruleSet) {
    if (colorOnly && !rule.colorDependent) continue;
    let raw;
    try {
      raw = await rule.run(page, ctx);
    } catch (error) {
      throw new Error(`Luật ${rule.id} lỗi: ${(error as Error).message}`, { cause: error });
    }
    for (const item of raw) findings.push(CheckFindingSchema.parse({ ...item, rule: rule.id, severity: rule.severity, theme: input.theme }));
  }
  const counts = { block: 0, should: 0, hint: 0 };
  for (const finding of findings) counts[finding.severity] += 1;
  return FrameChecksSchema.parse({
    schemaVersion: 1,
    frame: input.frame,
    version: input.version,
    theme: input.theme,
    ranAt: new Date().toISOString(),
    findings,
    counts,
  });
}
