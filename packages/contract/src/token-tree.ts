import { isTokenLike, type Token } from './tokens.js';

export interface FlatToken {
  /** Các đoạn của đường dẫn, ví dụ ["color", "text", "primary"]. */
  path: string[];
  token: Token;
}

/** Duyệt cây group và trả mọi token. Bỏ qua khoá `$...` và phần tử không phải object. */
export function flattenTokens(group: Record<string, unknown>, prefix: string[] = []): FlatToken[] {
  const found: FlatToken[] = [];
  for (const [key, child] of Object.entries(group)) {
    if (key.startsWith('$') || typeof child !== 'object' || child === null || Array.isArray(child)) continue;
    const path = [...prefix, key];
    if (isTokenLike(child)) found.push({ path, token: child as Token });
    else found.push(...flattenTokens(child as Record<string, unknown>, path));
  }
  return found;
}
