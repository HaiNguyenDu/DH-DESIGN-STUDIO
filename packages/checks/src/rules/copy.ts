import type { CheckRule, RawFinding, TextEntry } from '../types.js';
import { nodeIdOf, roundRect } from '../dom.js';

const snippet = (text: string) => (text.length > 60 ? `${text.slice(0, 59)}…` : text);

const at = (entry: TextEntry) => ({ ...(entry.node ? { node: entry.node } : {}), rect: entry.rect });

// "Gạch dài giữa câu": gạch đứng một mình (ô trống kiểu "—") không tính.
const DASHES = /[–—]/;
const EMOJI = /\p{Extended_Pictographic}/u;
const PLACEHOLDER_WORDS = /\b(?:lorem|ipsum|todo)\b|\bx{3,}\b/i;
const PLACEHOLDER_LABELS = /^(?:text|label|title)(?:\s*\d+)?$/i;
const VIETNAMESE_MARKS = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/i;

/** Từ chữ cái, bỏ dấu câu hai đầu. */
const wordsOf = (text: string) =>
  text
    .split(/\s+/)
    .map((word) => word.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ''))
    .filter(Boolean);

const languageOf = (text: string): 'vi' | 'en' | undefined => {
  if (VIETNAMESE_MARKS.test(text)) return 'vi';
  const letters = text.match(/\p{L}/gu) ?? [];
  return letters.length >= 2 && letters.every((letter) => /[A-Za-z]/.test(letter)) ? 'en' : undefined;
};

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Cách viết chấp nhận được của một giá trị fixture: số cho phép định dạng theo locale (`412`, `1.204`, `1,204`). */
function acceptedForms(value: string | number | boolean): string[] {
  if (typeof value !== 'number') return [String(value)];
  return [...new Set([String(value), value.toLocaleString('vi-VN'), value.toLocaleString('en-US'), String(value).replace('.', ',')])];
}

const fixtureAt = (fixtures: Record<string, unknown>, path: string): unknown =>
  path.split('.').reduce<unknown>((current, key) => (current !== null && typeof current === 'object' && Object.hasOwn(current, key) ? (current as Record<string, unknown>)[key] : undefined), fixtures);

export const copyRules: CheckRule[] = [
  {
    id: 'C-COPY-01',
    severity: 'block',
    colorDependent: false,
    async run(_page, ctx) {
      const findings: RawFinding[] = [];
      for (const entry of await ctx.texts()) {
        const dash = DASHES.exec(entry.text)?.[0];
        if (!dash || entry.text === dash) continue;
        findings.push({
          ...at(entry),
          measured: { text: snippet(entry.text), character: dash },
          expected: 'không có gạch dài "—" hoặc "–" trong câu',
          message: `Chữ "${snippet(entry.text)}" có gạch dài "${dash}".`,
          fix: 'Thay bằng dấu phẩy, dấu hai chấm hoặc tách thành hai câu.',
        });
      }
      return findings;
    },
  },
  {
    id: 'C-COPY-02',
    severity: 'block',
    colorDependent: false,
    async run(_page, ctx) {
      const findings: RawFinding[] = [];
      for (const entry of await ctx.texts()) {
        const emoji = EMOJI.exec(entry.text)?.[0];
        if (!emoji) continue;
        findings.push({
          ...at(entry),
          measured: { text: snippet(entry.text), character: emoji },
          expected: 'không có emoji',
          message: `Chữ "${snippet(entry.text)}" có emoji ${emoji}.`,
          fix: 'Bỏ emoji, hoặc dùng icon Material Symbols Rounded nếu cần biểu tượng.',
        });
      }
      return findings;
    },
  },
  {
    id: 'C-COPY-03',
    severity: 'should',
    colorDependent: false,
    async run(_page, ctx) {
      const withBang = (await ctx.texts()).filter((entry) => entry.text.includes('!'));
      const total = withBang.reduce((sum, entry) => sum + entry.text.split('!').length - 1, 0);
      const first = withBang.find((entry) => entry.text.split('!').length > 2) ?? withBang[1];
      if (total <= 1 || !first) return [];
      return [
        {
          ...at(first),
          measured: total,
          expected: 'tối đa 1 dấu "!" mỗi frame',
          message: `Frame có ${total} dấu "!", chỉ nên có tối đa một.`,
          fix: 'Giữ dấu "!" ở chỗ cần nhấn nhất, đổi các chỗ còn lại thành dấu chấm.',
        },
      ];
    },
  },
  {
    id: 'C-COPY-04',
    severity: 'should',
    colorDependent: false,
    async run(_page, ctx) {
      const findings: RawFinding[] = [];
      for (const entry of await ctx.texts()) {
        const words = wordsOf(entry.text);
        if (words.length < 2 || words.length > 6 || languageOf(entry.text) !== 'en') continue;
        const long = words.filter((word) => word.length >= 4);
        // Từ đầu câu luôn viết hoa; Title Case là khi có thêm một từ dài khác cũng viết hoa và không từ dài nào viết thường.
        if (long.length === 0 || !long.every((word) => /^\p{Lu}/u.test(word)) || long.every((word) => word === words[0])) continue;
        findings.push({
          ...at(entry),
          measured: entry.text,
          expected: 'sentence case: chỉ viết hoa chữ đầu câu và tên riêng',
          message: `Nhãn "${snippet(entry.text)}" viết hoa chữ đầu mọi từ.`,
          fix: `Đổi thành "${entry.text.charAt(0)}${entry.text.slice(1).toLowerCase()}".`,
        });
      }
      return findings;
    },
  },
  {
    id: 'C-COPY-05',
    severity: 'block',
    colorDependent: false,
    async run(_page, ctx) {
      const findings: RawFinding[] = [];
      for (const entry of await ctx.texts()) {
        const hit = PLACEHOLDER_WORDS.exec(entry.text)?.[0] ?? (PLACEHOLDER_LABELS.test(entry.text) ? entry.text : undefined);
        if (!hit) continue;
        findings.push({
          ...at(entry),
          measured: { text: snippet(entry.text), match: hit },
          expected: 'không chữ giữ chỗ (Lorem, TODO, xxx, "Text", "Label", "Title")',
          message: `Chữ "${snippet(entry.text)}" là chữ giữ chỗ.`,
          fix: 'Thay bằng copy thật lấy từ spec.md hoặc fixtures.json.',
        });
      }
      return findings;
    },
  },
  {
    id: 'C-COPY-06',
    severity: 'should',
    colorDependent: false,
    async run(_page, ctx) {
      const findings: RawFinding[] = [];
      const language = ctx.project?.contentLanguage ?? 'vi';
      for (const entry of await ctx.texts()) {
        const sides = entry.text.split(/\s*[·/]\s*/);
        if (sides.length !== 2) continue;
        const [first, second] = sides as [string, string];
        const [languageA, languageB] = [languageOf(first), languageOf(second)];
        if (!languageA || !languageB || languageA === languageB) continue;
        findings.push({
          ...at(entry),
          measured: { text: snippet(entry.text), languages: [languageA, languageB] },
          expected: `chỉ một ngôn ngữ (${language}) mỗi nhãn`,
          message: `Nhãn "${snippet(entry.text)}" ghép hai ngôn ngữ, trong khi contentLanguage chỉ có "${language}".`,
          fix: 'Giữ vế đúng contentLanguage, bỏ vế còn lại.',
        });
      }
      return findings;
    },
  },
  {
    id: 'C-COPY-07',
    severity: 'should',
    colorDependent: false,
    async run(_page, ctx) {
      const findings: RawFinding[] = [];
      const terms = (ctx.glossary?.terms ?? []).flatMap((term) => term.avoid.map((avoid) => ({ avoid, use: term.use }))).sort((a, b) => b.avoid.length - a.avoid.length);
      if (terms.length === 0) return findings;
      for (const entry of await ctx.texts()) {
        const lower = entry.text.toLowerCase();
        const taken: [number, number][] = [];
        for (const { avoid, use } of terms) {
          const match = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(avoid.toLowerCase())}(?![\\p{L}\\p{N}])`, 'u').exec(lower);
          if (!match) continue;
          const span: [number, number] = [match.index, match.index + avoid.length];
          // "chuỗi streak" đã báo thì không báo thêm "streak" nằm trong nó.
          if (taken.some(([start, end]) => span[0] < end && start < span[1])) continue;
          taken.push(span);
          findings.push({
            ...at(entry),
            measured: { text: snippet(entry.text), term: avoid },
            expected: `dùng "${use}"`,
            message: `Chữ "${snippet(entry.text)}" dùng "${avoid}", glossary.json quy định dùng "${use}".`,
            fix: `Đổi "${avoid}" thành "${use}".`,
          });
        }
      }
      return findings;
    },
  },
  {
    id: 'C-COPY-08',
    severity: 'block',
    colorDependent: false,
    async run(page, ctx) {
      const items = await page.evaluate(() =>
        Array.from(document.querySelectorAll('[data-fixture]'), (element) => {
          const owner = element.closest('[data-node]') ?? element;
          const box = owner.getBoundingClientRect();
          return {
            path: element.getAttribute('data-fixture') ?? '',
            text: (element.textContent ?? '').replace(/\s+/g, ' ').trim(),
            node: owner.getAttribute('data-node'),
            rect: { x: box.x, y: box.y, width: box.width, height: box.height },
          };
        }),
      );
      const findings: RawFinding[] = [];
      for (const item of items) {
        const node = nodeIdOf(item.node);
        const where = { ...(node ? { node } : {}), rect: roundRect(item.rect) };
        const value = ctx.fixtures ? fixtureAt(ctx.fixtures, item.path) : undefined;
        if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
          findings.push({
            ...where,
            measured: { fixture: item.path, text: snippet(item.text) },
            expected: 'đường dẫn trỏ tới một giá trị đơn trong data/fixtures.json',
            message: `data-fixture="${item.path}" ${value === undefined ? 'không có trong' : 'không phải giá trị đơn của'} fixtures.json.`,
            fix: 'Sửa data-fixture cho đúng đường dẫn, hoặc thêm giá trị vào data/fixtures.json.',
          });
          continue;
        }
        const forms = acceptedForms(value);
        const matches = forms.some((form) => new RegExp(`(?<!\\d)${escapeRegExp(form)}(?!\\d)`).test(item.text));
        if (matches) continue;
        findings.push({
          ...where,
          measured: { fixture: item.path, text: snippet(item.text) },
          expected: String(value),
          message: `Chữ "${snippet(item.text)}" không khớp fixtures.json (${item.path} = ${String(value)}).`,
          fix: `Sửa chữ thành "${String(value)}", hoặc cập nhật data/fixtures.json nếu số liệu đã đổi.`,
        });
      }
      return findings;
    },
  },
  {
    id: 'C-COPY-09',
    severity: 'should',
    colorDependent: false,
    async run(page) {
      const items = await page.evaluate(() => {
        const result: { node: string | null; rect: { x: number; y: number; width: number; height: number }; scrollWidth: number; clientWidth: number; text: string }[] = [];
        for (const element of Array.from(document.body.querySelectorAll('*'))) {
          const hasOwnText = Array.from(element.childNodes).some((child) => child.nodeType === Node.TEXT_NODE && (child.textContent ?? '').trim() !== '');
          if (!hasOwnText || element.closest('script, style, .icon') || !element.checkVisibility({ visibilityProperty: true })) continue;
          const style = getComputedStyle(element);
          // Inline không có clientWidth. text-overflow ellipsis/clip là cắt có chủ đích; vùng cuộn thì tràn là bình thường.
          if (element.clientWidth === 0 || style.textOverflow !== 'clip' || /auto|scroll/.test(style.overflowX)) continue;
          if (element.scrollWidth <= element.clientWidth + 1) continue;
          const owner = element.closest('[data-node]') ?? element;
          const box = owner.getBoundingClientRect();
          result.push({
            node: owner.getAttribute('data-node'),
            rect: { x: box.x, y: box.y, width: box.width, height: box.height },
            scrollWidth: element.scrollWidth,
            clientWidth: element.clientWidth,
            text: (element.textContent ?? '').replace(/\s+/g, ' ').trim(),
          });
        }
        return result;
      });
      return items.map((item): RawFinding => {
        const node = nodeIdOf(item.node);
        return {
          ...(node ? { node } : {}),
          rect: roundRect(item.rect),
          measured: { scrollWidth: item.scrollWidth, clientWidth: item.clientWidth },
          expected: 'chữ nằm gọn trong hộp (scrollWidth ≤ clientWidth)',
          message: `Chữ "${snippet(item.text)}" tràn hộp ${item.scrollWidth - item.clientWidth} px.`,
          fix: 'Rút ngắn chữ, cho xuống dòng, hoặc nới hộp. Nếu muốn cắt có chủ đích thì đặt text-overflow: ellipsis.',
        };
      });
    },
  },
];
