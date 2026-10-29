// Ghi JSON Schema của mọi loại file vào schemas/. Chạy sau khi build (npm run schema:export lo việc đó).
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildJsonSchemas, jsonSchemaFileName } from '../dist/index.js';

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'schemas');
const schemas = buildJsonSchemas();
const wanted = new Set(Object.keys(schemas).map((name) => jsonSchemaFileName(name)));

await mkdir(outDir, { recursive: true });
for (const file of await readdir(outDir)) {
  if (file.endsWith('.json') && !wanted.has(file)) await rm(join(outDir, file));
}
for (const [name, content] of Object.entries(schemas)) {
  await writeFile(join(outDir, jsonSchemaFileName(name)), content);
}
console.log(`schema:export: đã ghi ${wanted.size} file vào ${outDir}`);
