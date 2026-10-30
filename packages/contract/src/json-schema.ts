import { z } from 'zod';
import { FixturesSchema, GlossarySchema } from './data.js';
import { FigmaPlanSchema } from './figma-plan.js';
import { FlowsSchema } from './flows.js';
import { CommentSchema } from './comment.js';
import { ProjectSchema } from './project.js';
import { ReviewFrameSchema, ReviewRoundSchema } from './review.js';
import { ScreenSchema } from './screen.js';
import { SourcesSchema } from './sources.js';
import { StudioSettingsSchema, SystemSchema } from './studio.js';
import { TokenBaseSchema, TokenResolverSchema, TokenThemeSchema, TokensContrastSchema } from './tokens.js';
import { WorkspaceSchema } from './workspace.js';

/** Mỗi loại file một schema. Khoá là tên file JSON Schema: `schemas/<khoá>.schema.json`. */
export const fileSchemas = {
  workspace: WorkspaceSchema,
  project: ProjectSchema,
  screen: ScreenSchema,
  comment: CommentSchema,
  'review-round': ReviewRoundSchema,
  'review-frame': ReviewFrameSchema,
  'tokens-resolver': TokenResolverSchema,
  'tokens-base': TokenBaseSchema,
  'tokens-theme': TokenThemeSchema,
  'tokens-contrast': TokensContrastSchema,
  fixtures: FixturesSchema,
  glossary: GlossarySchema,
  flows: FlowsSchema,
  sources: SourcesSchema,
  studio: StudioSettingsSchema,
  system: SystemSchema,
  'figma-plan': FigmaPlanSchema,
} as const;
export type FileSchemaName = keyof typeof fileSchemas;

export const jsonSchemaFileName = (name: FileSchemaName) => `${name}.schema.json`;

/** JSON Schema (z.toJSONSchema) của mọi loại file, đúng nội dung sẽ ghi vào `schemas/`. */
export function buildJsonSchemas(): Record<FileSchemaName, string> {
  const entries = Object.entries(fileSchemas).map(([name, schema]) => [name, `${JSON.stringify(z.toJSONSchema(schema), null, 2)}\n`]);
  return Object.fromEntries(entries) as Record<FileSchemaName, string>;
}
