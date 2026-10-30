import { z } from 'zod';
import { IsoDate, SchemaVersion, Slug, uniqueBy } from './primitives.js';

export const ImageSourceSchema = z.strictObject({
  file: z.string().regex(/^images\/[^/]+(?:\/[^/]+)+$/, 'Đường dẫn tương đối trong assets/, dạng images/cover/sa-hinh-1.jpg'),
  role: Slug,
  url: z.url(),
  author: z.string().min(1),
  license: z.string().min(1),
  retrievedAt: IsoDate,
  notes: z.string().optional(),
});

/** `assets/SOURCES.json` */
export const SourcesSchema = z.strictObject({
  schemaVersion: SchemaVersion,
  sources: uniqueBy(ImageSourceSchema, (source) => source.file, 'sources[].file'),
});
export type Sources = z.infer<typeof SourcesSchema>;
