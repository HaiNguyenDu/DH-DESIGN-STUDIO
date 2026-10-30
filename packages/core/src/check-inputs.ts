import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Project, Screen } from '@studio/contract';
import type { FrameRecord } from './frames.js';

/** File dữ liệu mà luật kiểm đọc ngoài HTML/CSS của frame (docs/05): C-COPY-08, C-COPY-07, C-ASSET-*. */
const DATA_FILES = ['data/fixtures.json', 'data/glossary.json', 'assets/SOURCES.json'];

const sha = (...parts: string[]) => {
  const hash = createHash('sha256');
  for (const part of parts) hash.update(part).update('\0');
  return hash.digest('hex').slice(0, 16);
};

const readBytes = (path: string) =>
  readFile(path).then(
    (content) => content.toString('base64'),
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT' || error.code === 'EISDIR') return '';
      throw error;
    },
  );

/**
 * Băm đầu vào của luật dùng chung cả project: nội dung `fixtures.json`, `glossary.json`, `SOURCES.json`, danh sách frame (id và file,
 * cho C-CONTRACT-02) và những phần của `project.json` mà kết quả phụ thuộc (themes quyết định theme nào chạy luật không phụ thuộc màu,
 * contentLanguage cho C-COPY-06 và C-ASSET-03). Sửa tên project hay ảnh bìa không đổi băm.
 */
export async function hashProjectInputs(projectDir: string, project: Project, frames: readonly FrameRecord[]): Promise<string> {
  const files = await Promise.all(DATA_FILES.map((rel) => readBytes(join(projectDir, rel))));
  return sha(...files, JSON.stringify(frames.map((frame) => [frame.id, frame.file])), JSON.stringify([project.themes, project.contentLanguage]));
}

/** Khoá đầu vào của một frame: băm cả project cộng `states` của màn chứa frame. Kết hợp với phiên bản frame thì thành khoá của kết quả. */
export const frameInputsKey = (projectInputs: string, screen: Screen | undefined): string => sha(projectInputs, JSON.stringify(screen?.states ?? []));
