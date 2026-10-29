import { flattenTokens, type Token, type TokenBundle } from '@studio/contract';
import { TokenBuildError, type TokenIssue } from './errors.js';

type ThemeName = TokenBundle['themes'][number];

type Concrete<T> = T extends { $type: infer Type; $value: infer Value } ? { type: Type; value: Exclude<Value, string> } : never;

/** Token đã resolve: `value` là giá trị cụ thể, không còn alias. */
export type ResolvedToken = { path: string } & Concrete<Token>;

/** Mọi token của một theme, khoá là đường dẫn dạng a.b.c, giữ thứ tự khai báo. */
export type ResolvedTheme = Map<string, ResolvedToken>;

const aliasTarget = (value: string) => value.slice(1, -1);

/** Gộp theo resolutionOrder (base rồi theme). Token sau thắng token trước; token và group không được trùng đường dẫn. */
function mergeTokens(sources: Record<string, unknown>[], theme: ThemeName, issues: TokenIssue[]) {
  const merged = new Map<string, Token>();
  for (const source of sources) {
    for (const { path, token } of flattenTokens(source)) merged.set(path.join('.'), token);
  }
  const groups = new Set<string>();
  for (const path of merged.keys()) {
    const segments = path.split('.');
    for (let length = 1; length < segments.length; length++) groups.add(segments.slice(0, length).join('.'));
  }
  for (const path of groups) {
    if (merged.has(path)) issues.push({ path: [theme, ...path.split('.')], message: 'Đường dẫn vừa là token vừa là group sau khi gộp base và theme' });
  }
  return { merged, groups };
}

export function resolveTheme(theme: ThemeName, bundle: TokenBundle, issues: TokenIssue[]): ResolvedTheme {
  const themeFile = bundle.themeFiles[theme];
  const { merged, groups } = mergeTokens(themeFile ? [bundle.base, themeFile] : [bundle.base], theme, issues);
  const resolved: ResolvedTheme = new Map();
  const failed = new Set<string>();

  const fail = (path: string, message: string) => {
    failed.add(path);
    issues.push({ path: [theme, ...path.split('.')], message });
  };

  const resolve = (path: string, chain: string[]): ResolvedToken | undefined => {
    const done = resolved.get(path);
    if (done) return done;
    if (failed.has(path)) return undefined;
    const token = merged.get(path);
    if (!token) return undefined;
    if (typeof token.$value !== 'string') {
      const concrete = { path, type: token.$type, value: token.$value } as ResolvedToken;
      resolved.set(path, concrete);
      return concrete;
    }

    const target = aliasTarget(token.$value);
    if (chain.includes(target) || target === path) {
      fail(path, `Alias vòng: ${[...chain, path, target].join(' → ')}`);
      return undefined;
    }
    const targetToken = merged.get(target);
    if (!targetToken) {
      fail(path, groups.has(target) ? `Alias ${token.$value} trỏ tới group, không phải token` : `Alias ${token.$value} không trỏ tới token nào ở theme ${theme}`);
      return undefined;
    }
    if (targetToken.$type !== token.$type) {
      fail(path, `Alias ${token.$value} có $type "${targetToken.$type}", token này là "${token.$type}"`);
      return undefined;
    }
    const resolvedTarget = resolve(target, [...chain, path]);
    if (!resolvedTarget) {
      failed.add(path);
      return undefined;
    }
    const concrete = { ...resolvedTarget, path } as ResolvedToken;
    resolved.set(path, concrete);
    return concrete;
  };

  for (const path of merged.keys()) resolve(path, []);
  // Giữ thứ tự khai báo thay vì thứ tự hoàn tất resolve.
  return new Map([...merged.keys()].flatMap((path) => (resolved.has(path) ? [[path, resolved.get(path) as ResolvedToken] as const] : [])));
}

/** Resolve riêng từng theme: gộp file trước, rồi mới resolve alias. */
export function resolveThemes(bundle: TokenBundle): Record<ThemeName, ResolvedTheme> {
  const issues: TokenIssue[] = [];
  const result = {} as Record<ThemeName, ResolvedTheme>;
  for (const theme of bundle.themes) result[theme] = resolveTheme(theme, bundle, issues);
  if (issues.length > 0) throw new TokenBuildError(issues);
  return result;
}
