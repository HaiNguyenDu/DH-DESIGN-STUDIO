import type { FileSchemaName } from '@studio/contract';

const KINDS: [RegExp, FileSchemaName][] = [
  [/^project\.json$/, 'project'],
  [/^screens\/[^/]+\/screen\.json$/, 'screen'],
  [/^comments\/[^/]+\.json$/, 'comment'],
  [/^reviews\/[^/]+\/round\.json$/, 'review-round'],
  [/^reviews\/[^/]+\/frames\/[^/]+\.json$/, 'review-frame'],
  [/^tokens\/tokens\.resolver\.json$/, 'tokens-resolver'],
  [/^tokens\/tokens\.json$/, 'tokens-base'],
  [/^tokens\/themes\/[^/]+\.tokens\.json$/, 'tokens-theme'],
  [/^system\/tokens\.contrast\.json$/, 'tokens-contrast'],
  [/^system\/system\.json$/, 'system'],
  [/^data\/fixtures\.json$/, 'fixtures'],
  [/^data\/glossary\.json$/, 'glossary'],
  [/^flows\/flows\.json$/, 'flows'],
  [/^assets\/SOURCES\.json$/, 'sources'],
];

/** Schema của một file JSON trong project, theo đường dẫn tương đối kiểu POSIX (docs/03 mục 1). Không có thì file không được kiểm. */
export const schemaNameFor = (rel: string): FileSchemaName | undefined => KINDS.find(([pattern]) => pattern.test(rel))?.[1];

/** Ảnh chốt của vòng review (`reviews/round-NN/snapshots/...`): không phải nguồn của frame nào, sửa nó không đổi frame. */
export const isReviewSnapshotRel = (rel: string): boolean => /^reviews\/[^/]+\/snapshots\//.test(rel);
