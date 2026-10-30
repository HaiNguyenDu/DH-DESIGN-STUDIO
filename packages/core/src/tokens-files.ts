import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { buildProjectTokens, type TokenBuildResult } from '@studio/tokens';
import { writeFileAtomic, writeJsonAtomic } from './atomic-write.js';

/** Build token của project rồi ghi `system/tokens.css` và `system/tokens.contrast.json` (ghi nguyên tử). */
export async function writeProjectTokens(projectDir: string): Promise<TokenBuildResult> {
  const result = await buildProjectTokens(projectDir);
  const systemDir = join(projectDir, 'system');
  await mkdir(systemDir, { recursive: true });
  await writeFileAtomic(join(systemDir, 'tokens.css'), result.css);
  await writeJsonAtomic(join(systemDir, 'tokens.contrast.json'), result.contrast);
  return result;
}
