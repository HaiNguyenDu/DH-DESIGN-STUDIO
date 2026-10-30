import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { collectNodeRects, locateSelectors, nodeIdOf, roundRect } from '../dom.js';
import { collectCssSources, findContractViolations, parseHtmlSource, type CssViolation } from '../static-css.js';
import type { CheckRule, RawFinding } from '../types.js';

const exists = (path: string) => access(path).then(() => true, () => false);

const CONTRACT_05_FIX: Record<CssViolation['kind'], string> = {
  'media-query': 'Bỏ media query: frame có kích thước cố định theo thiết bị, không cần điểm gãy.',
  position: 'Bỏ sticky/fixed, dùng cấu trúc frame: thanh trên, vùng .scroll, vùng đáy.',
  'negative-margin': 'Bỏ margin âm, dùng gap, padding hoặc position: absolute trong cha position: relative.',
  'text-transform': 'Bỏ text-transform, viết sẵn chữ hoa/thường trong HTML.',
  'font-size-unit': 'Đặt cỡ chữ bằng px qua class t-* (var(--type-*-font-size)), không dùng vw, vh, %.',
};

const CONTRACT_05_MESSAGE: Record<CssViolation['kind'], (violation: CssViolation) => string> = {
  'media-query': (v) => `CSS có media query (@media ${v.value ?? ''}).`,
  position: (v) => `${v.selector ?? 'style'} dùng position: ${v.value ?? ''}.`,
  'negative-margin': (v) => `${v.selector ?? 'style'} dùng margin âm (${v.property ?? 'margin'}: ${v.value ?? ''}).`,
  'text-transform': (v) => `${v.selector ?? 'style'} dùng text-transform: ${v.value ?? ''}.`,
  'font-size-unit': (v) => `${v.selector ?? 'style'} đặt cỡ chữ theo đơn vị tương đối (font-size: ${v.value ?? ''}).`,
};

export const contractRules: CheckRule[] = [
  {
    id: 'C-CONTRACT-01',
    severity: 'block',
    colorDependent: false,
    async run(page) {
      const items = await page.evaluate(() => {
        // Control, ảnh, khối chữ chính (tiêu đề, đoạn, chữ có class t-*) và phần tử khai data-role đều phải có data-node.
        const REQUIRED = 'button, a, input, select, textarea, [role="button"], [data-nav], img, h1, h2, h3, h4, h5, h6, p, [data-role], [class~="t-title-lg"], [class~="t-title-sm"], [class~="t-body"], [class~="t-caption"], [class~="t-label-mono"]';
        const describe = (element: Element) => `${element.tagName.toLowerCase()}${element.classList[0] ? `.${element.classList[0]}` : ''}`;
        const box = (element: Element) => {
          const rect = element.getBoundingClientRect();
          return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
        };
        const visible = Array.from(document.body.querySelectorAll(REQUIRED)).filter(
          (element) => !element.closest('script, style, .icon') && element.checkVisibility({ visibilityProperty: true }),
        );
        const missing = visible
          .filter((element) => !element.hasAttribute('data-node') || element.getAttribute('data-node') === '')
          .map((element) => ({ selector: describe(element), parent: element.closest('[data-node]')?.getAttribute('data-node') ?? null, rect: box(element) }));
        const seen = new Map<string, Element[]>();
        for (const element of document.querySelectorAll('[data-node]')) {
          const id = element.getAttribute('data-node') ?? '';
          seen.set(id, [...(seen.get(id) ?? []), element]);
        }
        const duplicated = [...seen]
          .filter(([, elements]) => elements.length > 1)
          .map(([id, elements]) => ({ id, count: elements.length, rect: box(elements[1] as Element) }));
        return { missing, duplicated };
      });
      const findings: RawFinding[] = [];
      for (const item of items.missing) {
        const node = nodeIdOf(item.parent);
        findings.push({
          ...(node ? { node } : {}),
          rect: roundRect(item.rect),
          measured: { element: item.selector, 'data-node': null },
          expected: 'phần tử có data-node, dạng <mã màn>.<tênCamelCase>',
          message: `Phần tử <${item.selector}> thiếu data-node${node ? ` (nằm trong ${node})` : ''}.`,
          fix: 'Thêm data-node="<mã màn>.<tênCamelCase>" duy nhất trong frame.',
        });
      }
      for (const item of items.duplicated) {
        const node = nodeIdOf(item.id);
        findings.push({
          ...(node ? { node } : {}),
          rect: roundRect(item.rect),
          measured: { 'data-node': item.id, count: item.count },
          expected: 'mỗi data-node xuất hiện đúng một lần trong frame',
          message: `data-node="${item.id}" xuất hiện ${item.count} lần trong frame.`,
          fix: 'Đặt lại tên để mỗi phần tử có data-node riêng.',
        });
      }
      return findings;
    },
  },
  {
    id: 'C-CONTRACT-02',
    severity: 'block',
    colorDependent: false,
    async run(page, ctx) {
      const items = await page.evaluate(() =>
        Array.from(document.querySelectorAll('[data-nav]'), (element) => {
          const owner = element.closest('[data-node]') ?? element;
          const box = owner.getBoundingClientRect();
          return { nav: element.getAttribute('data-nav') ?? '', node: owner.getAttribute('data-node'), rect: { x: box.x, y: box.y, width: box.width, height: box.height } };
        }),
      );
      if (items.length === 0) return [];
      const known = new Set((await ctx.frames()).map((frame) => frame.id));
      const findings: RawFinding[] = [];
      for (const item of items) {
        if (item.nav === 'back' || known.has(item.nav)) continue;
        const node = nodeIdOf(item.node);
        findings.push({
          ...(node ? { node } : {}),
          rect: roundRect(item.rect),
          measured: { 'data-nav': item.nav },
          expected: 'mã frame có thật trong project (S08, S07@het-gio) hoặc "back"',
          message: `data-nav="${item.nav}" trỏ tới frame không có trong project.`,
          fix: 'Sửa data-nav thành mã frame đang có, hoặc tạo màn/trạng thái đó trong screen.json.',
        });
      }
      return findings;
    },
  },
  {
    id: 'C-CONTRACT-03',
    severity: 'block',
    colorDependent: false,
    async run(_page, ctx) {
      // Rule của cả màn, nên chỉ báo ở frame mặc định để frame trạng thái không lặp lại.
      if (ctx.frame.includes('@') || ctx.frame.startsWith('DS-')) return [];
      const base = { rect: ctx.frameRect, expected: 'screen.json hợp lệ theo schema, mọi trạng thái khai báo có file' };
      const { screen } = ctx;
      if (screen.status === 'missing') {
        return [{ ...base, measured: { file: `screens/${ctx.frame}/screen.json` }, message: `Màn ${ctx.frame} chưa có screen.json.`, fix: 'Tạo screen.json bằng "studio screen create".' }];
      }
      if (screen.status === 'invalid') {
        return [{ ...base, measured: { file: `screens/${ctx.frame}/screen.json`, errors: screen.message }, message: `screen.json của ${ctx.frame} không hợp lệ: ${screen.message}`, fix: 'Sửa screen.json theo schema (packages/contract/schemas/screen.json).' }];
      }
      const dir = join(ctx.projectDir, 'screens', ctx.frame);
      const findings: RawFinding[] = [];
      if (screen.value.code !== ctx.frame) {
        findings.push({ ...base, measured: { code: screen.value.code }, message: `screen.json có code "${screen.value.code}" nhưng nằm trong thư mục ${ctx.frame}.`, fix: `Đổi code thành "${ctx.frame}" hoặc chuyển file về đúng thư mục.` });
      }
      for (const state of screen.value.states) {
        if (await exists(join(dir, state.file))) continue;
        findings.push({ ...base, measured: { state: state.id, file: `screens/${ctx.frame}/${state.file}` }, message: `Trạng thái "${state.id}" khai báo file ${state.file} nhưng file không có.`, fix: `Tạo ${state.file} cùng cấp với index.html, hoặc bỏ trạng thái khỏi screen.json.` });
      }
      return findings;
    },
  },
  {
    id: 'C-CONTRACT-04',
    severity: 'block',
    colorDependent: false,
    async run(page, ctx) {
      const html = await ctx.source();
      if (html === '') return [];
      // Đọc nguồn, không đọc DOM: Studio tự chèn runtime vào DOM khi render.
      const { scripts } = await ctx.memo('html-parts', () => parseHtmlSource(page, html));
      return scripts.map((tag) => ({
        rect: ctx.frameRect,
        measured: { tag },
        expected: 'không có thẻ <script> trong file nguồn',
        message: `File nguồn của frame có thẻ script: ${tag}`,
        fix: 'Bỏ thẻ script. Agent không viết JS, Studio tự chèn runtime khi hiển thị.',
      }));
    },
  },
  {
    id: 'C-CONTRACT-05',
    severity: 'should',
    colorDependent: false,
    async run(page, ctx) {
      const found = (await collectCssSources(page, ctx)).flatMap((source) => findContractViolations(source).map((violation) => ({ source, violation })));
      if (found.length === 0) return [];
      const located = await locateSelectors(page, found.map(({ violation }) => (violation.selector && !violation.selector.includes(':') ? violation.selector : '')));
      const nodeRects = found.some(({ source }) => source.node) ? await ctx.memo('node-rects', () => collectNodeRects(page)) : undefined;
      return found.map(({ source, violation }, index): RawFinding => {
        const element = located[index];
        const inlineRect = source.node ? nodeRects?.get(source.node) : undefined;
        const node = element?.node ?? nodeIdOf(source.node);
        return {
          ...(node ? { node } : {}),
          rect: element?.rect ?? inlineRect ?? ctx.frameRect,
          measured: {
            file: source.file,
            ...(violation.line ? { line: violation.line } : {}),
            ...(violation.selector ? { selector: violation.selector } : {}),
            ...(violation.property ? { property: violation.property } : {}),
            ...(violation.value ? { value: violation.value } : {}),
          },
          expected: 'chỉ CSS trong danh sách được phép của docs/03 mục 6.3',
          message: `${CONTRACT_05_MESSAGE[violation.kind](violation)} (${source.file})`,
          fix: CONTRACT_05_FIX[violation.kind],
        };
      });
    },
  },
];
