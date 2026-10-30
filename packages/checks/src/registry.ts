import { a11yRules } from './rules/a11y.js';
import { assetRules } from './rules/asset.js';
import { contractRules } from './rules/contract.js';
import { copyRules } from './rules/copy.js';
import { layoutRules } from './rules/layout.js';
import { styleRules } from './rules/style.js';
import { tokRules } from './rules/tok.js';
import { xfRules } from './rules/xf.js';
import type { CheckRule, ProjectRule } from './types.js';

/** Danh sách luật theo thứ tự mã (docs/05 mục 1). Mã cố định, không đánh lại số. */
export const rules: CheckRule[] = [...copyRules, ...a11yRules, ...tokRules, ...styleRules, ...layoutRules, ...assetRules, ...contractRules];

/** Luật xuyên màn (docs/05 mục 1.8), chạy riêng ở cấp project (`studio check --project-wide`), không nằm trong `rules`. */
export const projectRules: ProjectRule[] = [...xfRules];
