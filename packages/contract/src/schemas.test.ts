import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildJsonSchemas, fileSchemas, jsonSchemaFileName, ProjectSchema } from './index.js';

const schemasDir = resolve(import.meta.dirname, '../schemas');
const sampleProject = resolve(import.meta.dirname, '../../../fixtures/sample-project/project.json');

// Danh sách theo docs/03: mỗi loại file một schema.
const EXPECTED = [
  'workspace', 'project', 'screen', 'comment', 'review-round', 'review-frame',
  'tokens-resolver', 'tokens-base', 'tokens-theme', 'tokens-contrast',
  'fixtures', 'glossary', 'flows', 'sources', 'studio', 'system', 'figma-plan',
].sort();
const TOKEN_FILES = ['tokens-resolver', 'tokens-base', 'tokens-theme'];

describe('AC4: schemas/*.json khớp zod và đủ danh sách', () => {
  it('fileSchemas có đủ các loại file của docs/03', () => {
    expect(Object.keys(fileSchemas).sort()).toEqual(EXPECTED);
  });

  it('thư mục schemas/ có đúng một file cho mỗi loại, không thừa không thiếu', async () => {
    const files = (await readdir(schemasDir)).filter((file) => file.endsWith('.json')).sort();
    expect(files).toEqual(EXPECTED.map((name) => jsonSchemaFileName(name as keyof typeof fileSchemas)).sort());
  });

  it('xuất lại từ zod hiện tại không tạo diff với schemas/*.json', async () => {
    for (const [name, content] of Object.entries(buildJsonSchemas())) {
      const onDisk = await readFile(resolve(schemasDir, jsonSchemaFileName(name as keyof typeof fileSchemas)), 'utf8');
      expect(onDisk, `${name}.schema.json lệch zod; chạy npm run schema:export`).toBe(content);
    }
  });

  it('xuất hai lần cho cùng kết quả', () => {
    expect(buildJsonSchemas()).toEqual(buildJsonSchemas());
  });

  it.each(EXPECTED.filter((name) => !TOKEN_FILES.includes(name)))('%s: schemaVersion là literal 1', async (name) => {
    const schema = JSON.parse(await readFile(resolve(schemasDir, `${name}.schema.json`), 'utf8'));
    expect(schema.properties.schemaVersion.const).toBe(1);
  });

  it.each(TOKEN_FILES)('%s: schemaVersion nằm ở $extensions["studio.contract"]', async (name) => {
    const schema = JSON.parse(await readFile(resolve(schemasDir, `${name}.schema.json`), 'utf8'));
    expect(schema.properties.$extensions.properties['studio.contract'].properties.schemaVersion.const).toBe(1);
  });
});

describe('AC5: project.themes', () => {
  const base = async () => JSON.parse(await readFile(sampleProject, 'utf8'));
  const parse = async (themes: unknown) => ProjectSchema.safeParse({ ...(await base()), themes });

  it.each([[['light']], [['dark']], [['light', 'dark']]])('nhận %j', async (themes) => {
    expect((await parse(themes)).success).toBe(true);
  });

  it.each([
    ['mảng rỗng', []],
    ['phần tử lặp', ['light', 'light']],
    ['phần tử lặp dark', ['dark', 'dark']],
    ['giá trị khác', ['blue']],
    ['có giá trị lạ cạnh light', ['light', 'sepia']],
    ['ba phần tử', ['light', 'dark', 'light']],
    ['không phải mảng', 'light'],
  ])('từ chối %s', async (_label, themes) => {
    const result = await parse(themes);
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((issue) => issue.path[0] === 'themes')).toBe(true);
  });
});
