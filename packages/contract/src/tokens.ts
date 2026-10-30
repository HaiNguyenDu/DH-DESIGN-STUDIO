import { z } from 'zod';
import { SchemaVersion, ThemeName } from './primitives.js';

/** Tên token/group: không bắt đầu bằng `$`, không chứa `{ } .` (DTCG 2025.10). */
export const TOKEN_NAME_PATTERN = /^[^${}.][^{}.]*$/;
const NAME_SEGMENT = '[^${}.][^{}.]*';
const ALIAS_PATTERN = new RegExp(`^\\{${NAME_SEGMENT}(?:\\.${NAME_SEGMENT})*\\}$`);

/** Alias chỉ dạng "{a.b.c}". `$ref` chỉ dùng trong resolver. */
export const AliasSchema = z.string().regex(ALIAS_PATTERN, 'Alias phải có dạng "{a.b.c}"');

const Unit = z.number().min(0).max(1);

const channelToHex = (channel: number) => Math.round(channel * 255).toString(16).padStart(2, '0');

/** Hex đúng với components: mỗi kênh bằng round(c × 255). Không xét hoa/thường. */
export const hexFromComponents = (components: readonly number[]) => `#${components.map(channelToHex).join('')}`.toUpperCase();

export const SrgbColorSchema = z
  .strictObject({
    colorSpace: z.literal('srgb'),
    components: z.tuple([Unit, Unit, Unit]),
    alpha: Unit.optional(),
    hex: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'hex gồm # và 6 chữ số hex'),
  })
  .refine((color) => color.hex.toUpperCase() === hexFromComponents(color.components), {
    path: ['hex'],
    message: 'hex không khớp components (mỗi kênh phải bằng round(c × 255))',
  });
export type SrgbColor = z.infer<typeof SrgbColorSchema>;

export const PxDimensionSchema = z.strictObject({ value: z.number(), unit: z.literal('px') });
export type PxDimension = z.infer<typeof PxDimensionSchema>;

export const ShadowLayerSchema = z.strictObject({
  color: SrgbColorSchema,
  offsetX: PxDimensionSchema,
  offsetY: PxDimensionSchema,
  blur: PxDimensionSchema,
  spread: PxDimensionSchema,
  inset: z.boolean().optional(),
});

export const TypographyValueSchema = z.strictObject({
  fontFamily: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]),
  fontSize: PxDimensionSchema,
  fontWeight: z.number().int().min(1).max(1000),
  letterSpacing: PxDimensionSchema,
  lineHeight: z.number().positive(),
});

const tokenOf = <Type extends string, Value extends z.ZodType>(type: Type, value: Value) =>
  z.strictObject({
    $type: z.literal(type),
    $value: z.union([value, AliasSchema], {
      error: `$value kiểu ${type} phải là object đúng kiểu hoặc alias "{a.b.c}" (file token không dùng $ref)`,
    }),
    $description: z.string().optional(),
    $deprecated: z.union([z.boolean(), z.string()]).optional(),
    $extensions: z.record(z.string(), z.unknown()).optional(),
  });

export const TokenSchema = z.discriminatedUnion('$type', [
  tokenOf('color', SrgbColorSchema),
  tokenOf('dimension', PxDimensionSchema),
  tokenOf('shadow', z.array(ShadowLayerSchema)),
  tokenOf('typography', TypographyValueSchema),
]);
export type Token = z.infer<typeof TokenSchema>;
export type TokenType = Token['$type'];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Phần tử có `$value` là token, còn lại là group. */
export const isTokenLike = (value: unknown): value is Record<string, unknown> => isRecord(value) && '$value' in value;

const tokenJsonSchema: Record<string, unknown> = z.toJSONSchema(TokenSchema);
delete tokenJsonSchema.$schema;

/**
 * Token hoặc group con. Phân nhánh theo sự có mặt của `$value` thay vì z.union
 * để lỗi bên trong token giữ nguyên path sâu (color.bg.canvas.$value.hex).
 */
const TokenNode: z.ZodType = z
  .unknown()
  .superRefine((value, ctx) => {
    if (!isRecord(value)) {
      ctx.addIssue({
        code: 'custom',
        message: 'Phải là token (có $type và $value) hoặc group (object). Khoá bắt đầu bằng $ chỉ gồm $description, $extensions; $type đặt ở từng token',
      });
      return;
    }
    const result = (isTokenLike(value) ? TokenSchema : NestedGroupSchema).safeParse(value);
    if (!result.success) for (const issue of result.error.issues) ctx.addIssue({ ...issue });
  })
  .meta({
    description: 'Token (đủ $type và $value) hoặc group con (object chứa token/group)',
    anyOf: [tokenJsonSchema, { type: 'object', description: 'Group: mỗi khoá là token hoặc group con' }],
  });

const checkNames = (group: Record<string, unknown>, ctx: z.RefinementCtx) => {
  for (const key of Object.keys(group)) {
    if (key === '$description' || key === '$extensions' || !isRecord(group[key])) continue;
    if (!TOKEN_NAME_PATTERN.test(key)) {
      ctx.addIssue({ code: 'custom', path: [key], message: 'Tên không được bắt đầu bằng $ hoặc chứa { } .' });
    }
  }
};

const groupOf = <Extensions extends z.ZodType>(extensions: Extensions) =>
  z
    .object({ $description: z.string().optional(), $extensions: extensions })
    .catchall(TokenNode)
    .superRefine(checkNames);

const NestedGroupSchema = groupOf(z.record(z.string(), z.unknown()).optional());

const ContractExtension = z.strictObject({ schemaVersion: SchemaVersion });

export const ContrastPairSchema = z.strictObject({
  fg: AliasSchema,
  bg: AliasSchema,
  kind: z.enum(['text', 'large-text', 'ui']),
});
export type ContrastPair = z.infer<typeof ContrastPairSchema>;

const rootGroupOf = <Extensions extends z.ZodRawShape>(extensions: Extensions) =>
  groupOf(z.looseObject({ 'studio.contract': ContractExtension, ...extensions }));

/** `tokens/tokens.json`: primitives, space, radius, type, shadow và `studio.pairs`. */
export const TokenBaseSchema = rootGroupOf({ 'studio.pairs': z.array(ContrastPairSchema).optional() });
export type TokenBase = z.infer<typeof TokenBaseSchema>;

/** `tokens/themes/<theme>.tokens.json` */
export const TokenThemeSchema = rootGroupOf({});
export type TokenTheme = z.infer<typeof TokenThemeSchema>;

export const TOKEN_FILE_PATH = 'tokens.json';
export const themeFilePath = (theme: z.infer<typeof ThemeName>) => `themes/${theme}.tokens.json` as const;

const SourceRef = z.strictObject({
  $ref: z.string().regex(/^(?:tokens\.json|themes\/(?:light|dark)\.tokens\.json)$/, '$ref chỉ nhận tokens.json hoặc themes/<theme>.tokens.json'),
});
const Sources = z.array(SourceRef).min(1);
const OrderRef = z.strictObject({
  $ref: z.string().regex(/^#\/(?:sets|modifiers)\/(?:base|theme)$/, '$ref trong resolutionOrder dạng #/sets/base hoặc #/modifiers/theme'),
});

/** `tokens/tokens.resolver.json`: DTCG Resolver Module 2025.10, tập con chặt. */
export const TokenResolverSchema = z.strictObject({
  $schema: z.literal('https://www.designtokens.org/schemas/2025.10/resolver.json').optional(),
  version: z.literal('2025.10'),
  name: z.string().optional(),
  description: z.string().optional(),
  sets: z.strictObject({
    base: z.strictObject({ description: z.string().optional(), sources: Sources }),
    theme: z.strictObject({ description: z.string().optional(), sources: Sources }).optional(),
  }),
  modifiers: z
    .strictObject({
      theme: z.strictObject({
        description: z.string().optional(),
        default: ThemeName,
        contexts: z.partialRecord(ThemeName, Sources),
      }),
    })
    .optional(),
  resolutionOrder: z.array(OrderRef).min(1),
  $extensions: z.looseObject({ 'studio.contract': ContractExtension }),
});
export type TokenResolver = z.infer<typeof TokenResolverSchema>;

const HexColor = z.string().regex(/^#[0-9A-F]{6}(?:[0-9A-F]{2})?$/, 'Hex 6 hoặc 8 chữ số, chữ hoa');
const TokenPath = z.string().regex(new RegExp(`^${NAME_SEGMENT}(?:\\.${NAME_SEGMENT})*$`), 'Đường dẫn token dạng a.b.c');

export const ContrastEntrySchema = z.strictObject({
  fg: TokenPath,
  bg: TokenPath,
  kind: z.enum(['text', 'large-text', 'ui']),
  fgHex: HexColor,
  bgHex: HexColor,
  compositedBg: HexColor,
  compositedFg: HexColor,
  ratio: z.number().min(1).max(21),
  threshold: z.union([z.literal(4.5), z.literal(3)]),
  pass: z.boolean(),
});

/** `system/tokens.contrast.json`: SINH RA, tính riêng từng theme. */
export const TokensContrastSchema = z.strictObject({
  schemaVersion: SchemaVersion,
  themes: z.partialRecord(ThemeName, z.array(ContrastEntrySchema)),
});
export type TokensContrast = z.infer<typeof TokensContrastSchema>;
