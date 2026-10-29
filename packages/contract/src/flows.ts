import { z } from 'zod';
import { FrameId, SchemaVersion, Slug, uniqueBy } from './primitives.js';

export const FlowSchema = z.strictObject({
  id: Slug,
  name: z.string().min(1),
  start: FrameId,
  description: z.string().optional(),
});

/** `flows/flows.json` */
export const FlowsSchema = z.strictObject({
  schemaVersion: SchemaVersion,
  flows: uniqueBy(FlowSchema, (flow) => flow.id, 'flows[].id'),
});
export type Flows = z.infer<typeof FlowsSchema>;
