import { readFile, realpath, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { sendNotFound } from './lan-access.js';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

export const mimeFor = (file: string): string =>
  MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';

/**
 * Decodes each path segment and rejects any segment that could escape the folder:
 * empty, `.`/`..`, starting with `.`, containing `/`, `\` or NUL (covers %2e%2e, %2f, absolute paths).
 * Returns null if the path is unsafe.
 */
export function safeSegments(rawSegments: string[]): string[] | null {
  const out: string[] = [];
  for (const raw of rawSegments) {
    let seg: string;
    try {
      seg = decodeURIComponent(raw);
    } catch {
      return null;
    }
    if (!seg || seg.startsWith('.') || /[/\\\0]/.test(seg)) return null;
    out.push(seg);
  }
  return out;
}

/** Real path of a file inside `root` (also after following symlinks), or null. */
export async function resolveInside(root: string, segments: string[]): Promise<string | null> {
  try {
    const realRoot = await realpath(root);
    const target = await realpath(path.join(realRoot, ...segments));
    if (!target.startsWith(realRoot + path.sep)) return null;
    return (await stat(target)).isFile() ? target : null;
  } catch {
    return null;
  }
}

export async function sendFile(
  req: IncomingMessage,
  res: ServerResponse,
  file: string,
  transform?: (html: string) => string,
): Promise<void> {
  let body: Buffer;
  try {
    body = await readFile(file);
  } catch {
    sendNotFound(res);
    return;
  }
  const type = mimeFor(file);
  if (transform && type.startsWith('text/html')) body = Buffer.from(transform(body.toString('utf8')));
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': body.length });
  res.end(req.method === 'HEAD' ? undefined : body);
}
