import { z } from 'zod';

export const SCHEMA_VERSION = 1 as const;

export const SchemaVersion = z.literal(SCHEMA_VERSION);

export const Slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug chỉ gồm a-z, 0-9 và dấu "-"');
export const Ulid = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/, 'ULID gồm 26 ký tự Crockford base32');
export const IsoDateTime = z.iso.datetime({ offset: true });
export const IsoDate = z.iso.date();

export const ScreenCode = z.string().regex(/^S\d{2,3}$/, 'Mã màn dạng S07 hoặc S112');
/** Mã luật cố định của bộ kiểm; nhóm có thể chứa số (C-A11Y-01). */
export const RuleId = z.string().regex(/^C-[A-Z][A-Z0-9]*-\d{2}$/, 'Mã luật dạng C-TOK-04 hoặc C-A11Y-01');
export const FrameId = z
  .string()
  .regex(/^(?:S\d{2,3}(?:@[a-z0-9]+(?:-[a-z0-9]+)*)?|DS-[a-z0-9]+(?:-[a-z0-9]+)*)$/, 'ID frame dạng S07, S07@het-gio hoặc DS-colors');
export const NodeId = z
  .string()
  .regex(/^(?:S\d{2,3}|DS-[a-z0-9]+(?:-[a-z0-9]+)*)(?:\.[a-z][A-Za-z0-9]*)?$/, 'data-node dạng S07 hoặc S07.primaryCta');
export const FrameVersion = z.string().regex(/^[0-9a-f]{12}$/, 'Phiên bản frame là 12 ký tự hex thường');
export const ProjectRef = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Tham chiếu project dạng <workspace>/<slug>');

export const DeviceId = z.enum(['android-medium', 'android-compact', 'ios-standard', 'ios-pro', 'ios-se']);
export const Platform = z.enum(['android', 'ios']);
export const ThemeName = z.enum(['light', 'dark']);

export const Actor = z.strictObject({
  kind: z.enum(['human', 'agent']),
  name: z.string().min(1),
});

export const Point = z.strictObject({ x: z.number(), y: z.number() });

const hasUniqueValues = (values: readonly unknown[]) => new Set(values).size === values.length;

/** Mảng không rỗng, không phần tử lặp. */
export const uniqueArray = <T extends z.ZodType>(item: T, what: string) =>
  z.array(item).min(1).refine(hasUniqueValues, `${what} không được lặp`);

/** Mảng (có thể rỗng) có khoá định danh duy nhất. */
export const uniqueBy = <T extends z.ZodType>(item: T, key: (value: z.infer<T>) => string, what: string) =>
  z.array(item).refine((items) => hasUniqueValues(items.map(key)), `${what} không được lặp`);
