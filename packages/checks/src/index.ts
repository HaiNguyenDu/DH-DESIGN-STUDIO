import { FrameChecksSchema, type CheckFinding, type FrameChecks } from '@studio/contract';
import type { Page } from 'playwright';

export interface CheckContext {
  frame: string;
  version: string;
  theme: 'light' | 'dark';
  device: string;
  projectDir: string;
}

/** Một luật kiểm (docs/05 mục 1): chạy trên DOM đã render, trả về các vi phạm. */
export interface CheckRule {
  id: string;
  severity: CheckFinding['severity'];
  run(page: Page, ctx: CheckContext): Promise<CheckFinding[]>;
}

/** Danh sách luật. Ở mốc này chưa có luật nào, nên mọi frame cho kết quả rỗng. */
export const rules: CheckRule[] = [];

export async function runChecks(page: Page, ctx: CheckContext): Promise<FrameChecks> {
  const findings: CheckFinding[] = [];
  for (const rule of rules) findings.push(...(await rule.run(page, ctx)));
  const counts = { block: 0, should: 0, hint: 0 };
  for (const finding of findings) counts[finding.severity] += 1;
  return FrameChecksSchema.parse({
    schemaVersion: 1,
    frame: ctx.frame,
    version: ctx.version,
    theme: ctx.theme,
    ranAt: new Date().toISOString(),
    findings,
    counts,
  });
}
