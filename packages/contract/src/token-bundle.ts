import { z } from 'zod';
import { ThemesSchema } from './project.js';
import { ThemeName } from './primitives.js';
import { flattenTokens } from './token-tree.js';
import { TokenBaseSchema, TokenResolverSchema, TokenThemeSchema, themeFilePath, TOKEN_FILE_PATH, type TokenResolver } from './tokens.js';

type Theme = z.infer<typeof ThemeName>;
type Issue = (path: PropertyKey[], message: string) => void;

const sameRefs = (sources: { $ref: string }[] | undefined, expected: string) =>
  sources?.length === 1 && sources[0]?.$ref === expected;

function checkResolver(resolver: TokenResolver, themes: readonly Theme[], issue: Issue) {
  const base = ['resolver'];
  if (!sameRefs(resolver.sets.base.sources, TOKEN_FILE_PATH)) {
    issue([...base, 'sets', 'base', 'sources'], `Set base chỉ gồm một nguồn { "$ref": "${TOKEN_FILE_PATH}" }`);
  }

  const { modifiers } = resolver;
  const onlyTheme = themes[0];
  if (themes.length === 1 && onlyTheme) {
    if (modifiers) issue([...base, 'modifiers'], 'Project chỉ có một theme thì không khai modifiers; dùng set "theme"');
    if (!resolver.sets.theme) issue([...base, 'sets', 'theme'], `Project một theme cần set "theme" trỏ tới ${themeFilePath(onlyTheme)}`);
    else if (!sameRefs(resolver.sets.theme.sources, themeFilePath(onlyTheme))) {
      issue([...base, 'sets', 'theme', 'sources'], `Set "theme" phải là một nguồn { "$ref": "${themeFilePath(onlyTheme)}" }`);
    }
  } else {
    if (resolver.sets.theme) issue([...base, 'sets', 'theme'], 'Project nhiều theme dùng modifier "theme", không dùng set "theme"');
    if (!modifiers) issue([...base, 'modifiers'], 'Project nhiều theme phải khai modifier "theme"');
  }

  if (modifiers) {
    const path = [...base, 'modifiers', 'theme'];
    const contexts = Object.keys(modifiers.theme.contexts).sort();
    if (contexts.join() !== [...themes].sort().join()) {
      issue([...path, 'contexts'], `Khoá contexts (${contexts.join(', ')}) phải bằng project.themes (${themes.join(', ')})`);
    }
    if (!themes.includes(modifiers.theme.default)) {
      issue([...path, 'default'], `default "${modifiers.theme.default}" phải thuộc project.themes (${themes.join(', ')})`);
    }
    for (const [theme, sources] of Object.entries(modifiers.theme.contexts)) {
      if (!sameRefs(sources, themeFilePath(theme as Theme))) {
        issue([...path, 'contexts', theme], `Context "${theme}" phải là một nguồn { "$ref": "${themeFilePath(theme as Theme)}" }`);
      }
    }
  }

  const expectedOrder = ['#/sets/base', themes.length === 1 ? '#/sets/theme' : '#/modifiers/theme'];
  if (resolver.resolutionOrder.map((entry) => entry.$ref).join() !== expectedOrder.join()) {
    issue([...base, 'resolutionOrder'], `resolutionOrder phải là ${expectedOrder.map((ref) => `"${ref}"`).join(', ')}`);
  }
}

function checkThemeFiles(themes: readonly Theme[], themeFiles: Partial<Record<Theme, Record<string, unknown>>>, issue: Issue) {
  for (const theme of themes) {
    if (!themeFiles[theme]) issue(['themeFiles', theme], `Thiếu file ${themeFilePath(theme)}`);
  }
  for (const theme of Object.keys(themeFiles)) {
    if (!themes.includes(theme as Theme)) issue(['themeFiles', theme], `Project không khai theme "${theme}"`);
  }

  const [reference, ...others] = themes.filter((theme) => themeFiles[theme]);
  const referenceFile = reference && themeFiles[reference];
  if (!reference || !referenceFile) return;
  const expected = new Map(flattenTokens(referenceFile).map(({ path, token }) => [path.join('.'), token.$type]));
  for (const theme of others) {
    const file = themeFiles[theme];
    if (!file) continue;
    const actual = new Map(flattenTokens(file).map(({ path, token }) => [path.join('.'), token.$type]));
    for (const [path, type] of expected) {
      const actualType = actual.get(path);
      if (actualType === undefined) issue(['themeFiles', theme, ...path.split('.')], `Thiếu token có ở theme ${reference}`);
      else if (actualType !== type) {
        issue(['themeFiles', theme, ...path.split('.'), '$type'], `$type "${actualType}" khác "${type}" ở theme ${reference}`);
      }
    }
    for (const path of actual.keys()) {
      if (!expected.has(path)) issue(['themeFiles', theme, ...path.split('.')], `Token không có ở theme ${reference}`);
    }
  }
}

/** Mọi file token của một project, kèm `project.themes` để kiểm chéo. */
export const TokenBundleSchema = z
  .strictObject({
    themes: ThemesSchema,
    resolver: TokenResolverSchema,
    base: TokenBaseSchema,
    themeFiles: z.partialRecord(ThemeName, TokenThemeSchema),
  })
  .superRefine((bundle, ctx) => {
    const issue: Issue = (path, message) => ctx.addIssue({ code: 'custom', path, message });
    checkResolver(bundle.resolver, bundle.themes, issue);
    checkThemeFiles(bundle.themes, bundle.themeFiles, issue);
  });
export type TokenBundle = z.infer<typeof TokenBundleSchema>;

/** Kiểm schema từng file và các luật chéo. Lỗi nằm ở `result.error.issues[].path`. */
export const validateTokenBundle = (input: unknown) => TokenBundleSchema.safeParse(input);
