import type { ZodError } from 'zod';

export interface TokenIssue {
  path: PropertyKey[];
  message: string;
}

/** Lỗi build token. `issues[].path` cùng dạng với path của zod. */
export class TokenBuildError extends Error {
  readonly issues: TokenIssue[];

  constructor(issues: TokenIssue[]) {
    super(issues.map((issue) => `${issue.path.map(String).join('.') || '(gốc)'}: ${issue.message}`).join('\n'));
    this.name = 'TokenBuildError';
    this.issues = issues;
  }

  static fromZod(error: ZodError, prefix: PropertyKey[] = []) {
    return new TokenBuildError(error.issues.map((issue) => ({ path: [...prefix, ...issue.path], message: issue.message })));
  }
}
