import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ProjectSchema, TokenBundleSchema, themeFilePath, type TokenBundle, type TokensContrast } from '@studio/contract';
import { buildContrast } from './contrast.js';
import { renderTokensCss } from './css.js';
import { TokenBuildError } from './errors.js';
import { resolveThemes } from './resolve.js';

export interface TokenBuildResult {
  /** Nội dung `system/tokens.css`. */
  css: string;
  contrast: TokensContrast;
  /** Nội dung `system/tokens.contrast.json`. */
  contrastJson: string;
}

/** Kiểm bundle (schema và luật chéo), resolve từng theme, rồi sinh tokens.css và tokens.contrast.json. */
export function buildTokens(input: unknown): TokenBuildResult {
  const parsed = TokenBundleSchema.safeParse(input);
  if (!parsed.success) throw TokenBuildError.fromZod(parsed.error);
  const bundle: TokenBundle = parsed.data;

  const resolved = resolveThemes(bundle);
  const pairs = bundle.base.$extensions['studio.pairs'] ?? [];
  const contrast = buildContrast(bundle.themes, resolved, pairs);
  return { css: renderTokensCss(bundle.themes, resolved), contrast, contrastJson: `${JSON.stringify(contrast, null, 2)}\n` };
}

async function readJson(file: string, optional = false): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if (optional && (error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw new TokenBuildError([{ path: [file], message: `Không đọc được file: ${(error as Error).message}` }]);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new TokenBuildError([{ path: [file], message: `JSON hỏng: ${(error as Error).message}` }]);
  }
}

/** Đọc project.json và các file trong tokens/ của một project thành bundle chưa kiểm. */
export async function readTokenBundle(projectDir: string): Promise<unknown> {
  const project = ProjectSchema.safeParse(await readJson(join(projectDir, 'project.json')));
  if (!project.success) throw TokenBuildError.fromZod(project.error, ['project.json']);

  const tokensDir = join(projectDir, 'tokens');
  const themeFiles: Record<string, unknown> = {};
  for (const theme of project.data.themes) {
    const file = await readJson(join(tokensDir, themeFilePath(theme)), true);
    if (file !== undefined) themeFiles[theme] = file;
  }
  return {
    themes: project.data.themes,
    resolver: await readJson(join(tokensDir, 'tokens.resolver.json')),
    base: await readJson(join(tokensDir, 'tokens.json')),
    themeFiles,
  };
}

export async function buildProjectTokens(projectDir: string): Promise<TokenBuildResult> {
  return buildTokens(await readTokenBundle(projectDir));
}
