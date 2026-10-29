import { Slug } from '@studio/contract';

export type FrameTarget =
  | { kind: 'runtime' }
  | { kind: 'file'; workspace: string; project: string; rel: string }
  | { kind: 'forbidden' }
  | { kind: 'notFound' };

/**
 * `/<workspace>/<project>/<đường dẫn trong project>` hoặc `/__studio/runtime.js`.
 * Từ chối (forbidden) đường dẫn giải mã ra `..`, dấu gạch chéo hay NUL trong một đoạn.
 */
export function parseFrameUrl(url: string): FrameTarget {
  const pathname = url.split(/[?#]/)[0] ?? '';
  const segments: string[] = [];
  for (const raw of pathname.split('/')) {
    let segment: string;
    try {
      segment = decodeURIComponent(raw);
    } catch {
      return { kind: 'forbidden' };
    }
    if (/[\\/\0]/.test(segment) || segment === '..') return { kind: 'forbidden' };
    if (segment !== '' && segment !== '.') segments.push(segment);
  }

  if (segments[0] === '__studio') return segments.length === 2 && segments[1] === 'runtime.js' ? { kind: 'runtime' } : { kind: 'notFound' };
  const [workspace, project, ...rest] = segments;
  if (!workspace || !project || rest.length === 0 || !Slug.safeParse(workspace).success || !Slug.safeParse(project).success) return { kind: 'notFound' };
  return { kind: 'file', workspace, project, rel: rest.join('/') };
}
