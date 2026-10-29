import { z } from 'zod';
import { IsoDateTime, SchemaVersion, Slug } from './primitives.js';

export const WorkspaceSchema = z.strictObject({
  schemaVersion: SchemaVersion,
  slug: Slug,
  name: z.string().min(1),
  createdAt: IsoDateTime,
});
export type Workspace = z.infer<typeof WorkspaceSchema>;
