import { z } from 'zod';
import { DeviceId, FrameId, IsoDateTime, NodeId, RuleId, SchemaVersion, ScreenCode, Slug, uniqueBy } from './primitives.js';

export const ScreenStateSchema = z.strictObject({
  id: Slug,
  name: z.string().min(1),
  file: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*\.html$/, 'File frame trạng thái cùng cấp với index.html, dạng het-gio.html'),
});

export const WaiverSchema = z.strictObject({
  rule: RuleId,
  frame: FrameId,
  node: NodeId,
  reason: z.string().min(1),
  by: z.string().min(1),
  at: IsoDateTime,
});

export const ScreenStatusSchema = z.enum(['draft', 'in-review', 'changes-requested', 'approved']);
export type ScreenStatus = z.infer<typeof ScreenStatusSchema>;

export const ScreenSchema = z.strictObject({
  schemaVersion: SchemaVersion,
  code: ScreenCode,
  name: z.string().min(1),
  section: Slug,
  device: DeviceId,
  purpose: z.string().min(1).optional(),
  primaryAction: z.string().min(1).optional(),
  status: ScreenStatusSchema,
  owner: z.string().min(1).optional(),
  order: z.number().int().nonnegative().optional(),
  states: uniqueBy(ScreenStateSchema, (state) => state.id, 'states[].id'),
  viewport: z.strictObject({ scroll: z.boolean() }),
  waivers: z.array(WaiverSchema),
  updatedAt: IsoDateTime,
});
export type Screen = z.infer<typeof ScreenSchema>;
