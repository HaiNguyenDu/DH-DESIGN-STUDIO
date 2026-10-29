import { readFileSync, writeFileSync } from 'node:fs';
import { buildStudioTokensCss, type StudioTokens } from '../src/styles/build-tokens.ts';

const source = new URL('../src/styles/studio-tokens.json', import.meta.url);
const target = new URL('../src/styles/tokens.css', import.meta.url);
writeFileSync(target, buildStudioTokensCss(JSON.parse(readFileSync(source, 'utf8')) as StudioTokens));
