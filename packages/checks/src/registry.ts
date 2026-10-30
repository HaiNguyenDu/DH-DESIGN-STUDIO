import { a11yRules } from './rules/a11y.js';
import { assetRules } from './rules/asset.js';
import { contractRules } from './rules/contract.js';
import { copyRules } from './rules/copy.js';
import { layoutRules } from './rules/layout.js';
import { styleRules } from './rules/style.js';
import { tokRules } from './rules/tok.js';
import type { CheckRule } from './types.js';

/** Danh sách luật theo thứ tự mã (docs/05 mục 1). Mã cố định, không đánh lại số. */
export const rules: CheckRule[] = [...copyRules, ...a11yRules, ...tokRules, ...styleRules, ...layoutRules, ...assetRules, ...contractRules];
