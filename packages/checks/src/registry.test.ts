import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rules } from './registry.js';

type Level = 'block' | 'should' | 'hint';

/** 46 luật của docs/05 mục 1.1 đến 1.7 và mức của từng luật. */
const EXPECTED: Record<string, Level> = {
  'C-COPY-01': 'block',
  'C-COPY-02': 'block',
  'C-COPY-03': 'should',
  'C-COPY-04': 'should',
  'C-COPY-05': 'block',
  'C-COPY-06': 'should',
  'C-COPY-07': 'should',
  'C-COPY-08': 'block',
  'C-COPY-09': 'should',
  'C-A11Y-01': 'block',
  'C-A11Y-02': 'block',
  'C-A11Y-03': 'block',
  'C-A11Y-04': 'should',
  'C-A11Y-05': 'block',
  'C-A11Y-06': 'should',
  'C-TOK-01': 'block',
  'C-TOK-02': 'should',
  'C-TOK-03': 'should',
  'C-TOK-04': 'should',
  'C-TOK-05': 'should',
  'C-TOK-06': 'block',
  'C-TOK-07': 'block',
  'C-TOK-08': 'should',
  'C-STYLE-01': 'block',
  'C-STYLE-02': 'block',
  'C-STYLE-03': 'block',
  'C-STYLE-04': 'block',
  'C-STYLE-05': 'block',
  'C-STYLE-06': 'should',
  'C-LAYOUT-01': 'block',
  'C-LAYOUT-02': 'block',
  'C-LAYOUT-03': 'block',
  'C-LAYOUT-04': 'should',
  'C-LAYOUT-05': 'should',
  'C-LAYOUT-06': 'hint',
  'C-LAYOUT-07': 'should',
  'C-ASSET-01': 'block',
  'C-ASSET-02': 'block',
  'C-ASSET-03': 'block',
  'C-ASSET-04': 'should',
  'C-ASSET-05': 'block',
  'C-CONTRACT-01': 'block',
  'C-CONTRACT-02': 'block',
  'C-CONTRACT-03': 'block',
  'C-CONTRACT-04': 'block',
  'C-CONTRACT-05': 'should',
};

const LEVEL_OF: Record<string, Level> = { Chặn: 'block', 'Nên sửa': 'should', 'Gợi ý': 'hint' };

/** Đọc bảng luật ở docs/05 mục 1.1 đến 1.7 (mục 1.8 là kiểm xuyên màn, không thuộc registry). */
function docsTable(): Record<string, Level> {
  const doc = readFileSync(new URL('../../../docs/05-quality-gates.md', import.meta.url), 'utf8');
  const section = doc.slice(doc.indexOf('### 1.1'), doc.indexOf('### 1.8'));
  const table: Record<string, Level> = {};
  for (const [, id, level] of section.matchAll(/^\|\s*(C-[A-Z0-9]+-\d{2})\s*\|\s*([^|]+?)\s*\|/gm)) table[id as string] = LEVEL_OF[level as string] as Level;
  return table;
}

describe('registry', () => {
  it('có đúng 46 mã luật, mỗi mã một lần, đúng thứ tự mục 1.1 đến 1.7', () => {
    expect(rules).toHaveLength(46);
    expect(rules.map((rule) => rule.id)).toEqual(Object.keys(EXPECTED));
  });

  it('mức của từng luật đúng bảng', () => {
    expect(Object.fromEntries(rules.map((rule) => [rule.id, rule.severity]))).toEqual(EXPECTED);
  });

  it('danh sách mã và mức khớp bảng trong docs/05', () => {
    expect(EXPECTED).toEqual(docsTable());
  });
});
