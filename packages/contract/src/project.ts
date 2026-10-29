import { z } from 'zod';
import { DeviceId, FrameId, IsoDateTime, Platform, SchemaVersion, Slug, Ulid, uniqueArray, uniqueBy } from './primitives.js';

/** Chỉ nhận ["light"], ["dark"] hoặc ["light","dark"], đúng thứ tự này. */
export const ThemesSchema = z.union([
  z.tuple([z.literal('light')]),
  z.tuple([z.literal('dark')]),
  z.tuple([z.literal('light'), z.literal('dark')]),
]);
export type Themes = z.infer<typeof ThemesSchema>;

export const ProjectSectionSchema = z.strictObject({
  id: Slug,
  name: z.string().min(1),
});

export const ProjectSchema = z
  .strictObject({
    schemaVersion: SchemaVersion,
    id: Ulid,
    slug: Slug,
    name: z.string().min(1),
    workspace: Slug,
    status: z.enum(['active', 'archived']),
    platforms: uniqueArray(Platform, 'platforms'),
    devices: uniqueArray(DeviceId, 'devices'),
    defaultDevice: DeviceId,
    contentLanguage: z.string().regex(/^[a-z]{2,3}(?:-[A-Z]{2})?$/, 'Mã ngôn ngữ dạng vi hoặc en-US'),
    themes: ThemesSchema,
    sections: uniqueBy(ProjectSectionSchema, (section) => section.id, 'sections[].id'),
    coverFrame: FrameId.optional(),
    createdAt: IsoDateTime,
    updatedAt: IsoDateTime,
  })
  .refine((project) => project.devices.includes(project.defaultDevice), {
    path: ['defaultDevice'],
    message: 'defaultDevice phải thuộc devices',
  });
export type Project = z.infer<typeof ProjectSchema>;
