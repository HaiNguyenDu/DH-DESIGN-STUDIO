import { z } from 'zod';
import { FrameId, NodeId, Point, ProjectRef, SchemaVersion, ThemeName } from './primitives.js';

const VariablePath = z.string().regex(/^[^/]+(?:\/[^/]+)*$/, 'Tên biến dạng color/text/primary');
const FigmaHex = z.string().regex(/^#[0-9A-F]{6}(?:[0-9A-F]{2})?$/, 'Hex 6 hoặc 8 chữ số, chữ hoa');

export const FigmaVariableSchema = z.strictObject({
  name: VariablePath,
  type: z.enum(['COLOR', 'FLOAT']),
  modes: z.partialRecord(ThemeName, z.union([FigmaHex, z.number()])),
});

export const FigmaTextStyleSchema = z.strictObject({
  name: VariablePath,
  fontFamily: z.string().min(1),
  fontWeight: z.number().int().min(1).max(1000),
  fontSize: z.number().positive(),
  lineHeight: z.number().positive(),
  letterSpacing: z.number().optional(),
});

export const FigmaEffectSchema = z.strictObject({
  type: z.enum(['DROP_SHADOW', 'INNER_SHADOW']),
  color: FigmaHex,
  offsetX: z.number(),
  offsetY: z.number(),
  blur: z.number(),
  spread: z.number(),
});

export const FigmaEffectStyleSchema = z.strictObject({
  name: VariablePath,
  effects: z.array(FigmaEffectSchema),
});

const Sizing = z.enum(['FIXED', 'FILL', 'HUG']);
const Align = z.enum(['MIN', 'CENTER', 'MAX', 'SPACE_BETWEEN', 'STRETCH']);

export const FigmaLayoutSchema = z.strictObject({
  mode: z.enum(['NONE', 'HORIZONTAL', 'VERTICAL', 'GRID']),
  gap: z.number(),
  padding: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  primaryAlign: Align,
  counterAlign: Align,
});

const Box = z.strictObject({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });

export interface FigmaNode {
  node: string;
  type: 'FRAME' | 'TEXT' | 'INSTANCE' | 'RECTANGLE' | 'IMAGE';
  component?: string;
  layout?: z.infer<typeof FigmaLayoutSchema>;
  fill?: { variable?: string; image?: string };
  bounds?: z.infer<typeof Box>;
  sizing?: { h: z.infer<typeof Sizing>; v: z.infer<typeof Sizing> };
  overrides?: Record<string, string>;
  text?: string;
  textStyle?: string;
  children?: FigmaNode[];
}

export const FigmaNodeSchema: z.ZodType<FigmaNode> = z.lazy(() =>
  z.strictObject({
    node: NodeId,
    type: z.enum(['FRAME', 'TEXT', 'INSTANCE', 'RECTANGLE', 'IMAGE']),
    component: z.string().min(1).optional(),
    layout: FigmaLayoutSchema.optional(),
    fill: z.strictObject({ variable: VariablePath.optional(), image: z.string().min(1).optional() }).optional(),
    bounds: Box.optional(),
    sizing: z.strictObject({ h: Sizing, v: Sizing }).optional(),
    overrides: z.record(z.string(), z.string()).optional(),
    text: z.string().optional(),
    textStyle: VariablePath.optional(),
    children: z.array(FigmaNodeSchema).optional(),
  }),
);

export const FigmaFrameSchema = z.strictObject({
  id: FrameId,
  name: z.string().min(1),
  page: z.string().min(1),
  position: Point,
  size: z.strictObject({ w: z.number().positive(), h: z.number().positive() }),
  tree: FigmaNodeSchema,
});

/** `exports/figma-plan.json`: sinh từ DOM đã render. */
export const FigmaPlanSchema = z.strictObject({
  schemaVersion: SchemaVersion,
  project: ProjectRef,
  variables: z.array(FigmaVariableSchema),
  textStyles: z.array(FigmaTextStyleSchema),
  effectStyles: z.array(FigmaEffectStyleSchema),
  frames: z.array(FigmaFrameSchema),
  images: z.array(z.strictObject({ file: z.string().min(1), usedBy: z.array(NodeId) })),
  warnings: z.array(z.string()),
});
export type FigmaPlan = z.infer<typeof FigmaPlanSchema>;
