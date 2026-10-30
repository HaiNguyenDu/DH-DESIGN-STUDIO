import { z } from 'zod';
import { SchemaVersion } from './primitives.js';

/** `data/fixtures.json`: dữ liệu giả dùng chung, khoá tự do, giá trị là JSON. */
export const FixturesSchema = z.strictObject({ schemaVersion: SchemaVersion }).catchall(z.json());
export type Fixtures = z.infer<typeof FixturesSchema>;

export const GlossaryTermSchema = z.strictObject({
  use: z.string().min(1),
  avoid: z.array(z.string().min(1)),
});

/** `data/glossary.json` */
export const GlossarySchema = z.strictObject({
  schemaVersion: SchemaVersion,
  terms: z.array(GlossaryTermSchema),
});
export type Glossary = z.infer<typeof GlossarySchema>;
