import { z } from 'zod';
import { SchemaVersion, Slug, uniqueBy } from './primitives.js';

const Port = z.number().int().min(1024).max(65535);

/** `$STUDIO_HOME/studio.json`: cài đặt chung. */
export const StudioSettingsSchema = z.strictObject({
  schemaVersion: SchemaVersion,
  theme: z.enum(['system', 'light', 'dark']),
  ports: z.strictObject({ app: Port, frames: Port }),
  workspaceOrder: z.array(Slug).refine((slugs) => new Set(slugs).size === slugs.length, 'workspaceOrder không được lặp'),
  permissions: z.strictObject({ reviewerMayApprove: z.boolean() }),
});
export type StudioSettings = z.infer<typeof StudioSettingsSchema>;

export const SystemPageSchema = z.strictObject({
  slug: Slug,
  name: z.string().min(1),
  file: z.string().regex(/^pages\/[a-z0-9]+(?:-[a-z0-9]+)*\.html$/, 'File page Design System dạng pages/colors.html'),
});

/** `system/system.json`: meta các page Design System. Frame id của page là `DS-<slug>`. */
export const SystemSchema = z.strictObject({
  schemaVersion: SchemaVersion,
  pages: uniqueBy(SystemPageSchema, (page) => page.slug, 'pages[].slug'),
});
export type System = z.infer<typeof SystemSchema>;
