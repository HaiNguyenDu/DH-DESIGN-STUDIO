import type { Page } from 'playwright';
import { contrastRatio, flatBackdrop, floorRatio, over, parseComputedColor, rgbHex, type Rgba } from '../color.js';
import { contains, overlaps } from '../geometry.js';
import { hiddenTextShot, worstContrast } from '../pixels.js';
import type { CheckContext, CheckRule, RawFinding } from '../types.js';
import { controlProbes, tapProbes, textProbes, type Located, type TextProbe } from './probes.js';

const at = (located: Located) => ({ ...(located.node ? { node: located.node } : {}), rect: located.rect });

const snippet = (text: string) => (text.length > 40 ? `${text.slice(0, 39)}…` : text);

/** Chữ lớn theo WCAG 2.2: từ 24 px, hoặc từ 18.66 px và đậm 600 trở lên. */
const isLargeText = (fontSize: number, fontWeight: number) => fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 600);

/** Màu hiển thị của chữ: alpha của màu nhân với `opacity` của phần tử và tổ tiên. */
const foregroundOf = (probe: TextProbe): Rgba | undefined => {
  const color = parseComputedColor(probe.color);
  return color ? { rgb: color.rgb, alpha: color.alpha * probe.opacity } : undefined;
};

interface Contrast {
  ratio: number;
  /** `computed`: nền phẳng tính từ computed style. `pixels`: lấy mẫu ảnh chụp đã ẩn chữ. */
  method: 'computed' | 'pixels';
  background: string;
}

/** Hai đường đo tương phản: nền phẳng thì tính từ computed style; chữ trên ảnh thì lấy tương phản xấu nhất trên mọi điểm ảnh trong hộp chữ co 1 px. */
async function measure(page: Page, ctx: CheckContext, probe: TextProbe): Promise<Contrast | undefined> {
  const fg = foregroundOf(probe);
  if (!fg) return undefined;
  // Pixels outside the clip belong to whatever covers the scrolled-away part, not to this text.
  if (probe.underlay && probe.clip) {
    const backdrops = (await hiddenTextShot(page, ctx)).colorsIn(probe.boxes, 1, probe.clip);
    const ratio = worstContrast(fg, backdrops);
    if (ratio !== undefined) return { ratio, method: 'pixels', background: backdrops.length === 1 ? rgbHex(backdrops[0] ?? [0, 0, 0]) : `${backdrops.length} màu nền` };
  }
  const backdrop = flatBackdrop(probe.layers);
  return { ratio: contrastRatio(over(fg, backdrop).rgb, backdrop.rgb), method: 'computed', background: rgbHex(backdrop.rgb) };
}

const contrastFix = (threshold: number) =>
  `Đổi sang cặp màu token đạt ≥ ${threshold}:1 (xem system/tokens.contrast.json); chữ hoặc icon trên ảnh thì thêm lớp nền đặc bằng token dưới nó.`;

export const a11yRules: CheckRule[] = [
  {
    id: 'C-A11Y-01',
    severity: 'block',
    colorDependent: true,
    async run(page, ctx) {
      const findings: RawFinding[] = [];
      for (const probe of (await textProbes(page, ctx)).filter((item) => item.kind === 'text')) {
        const threshold = isLargeText(probe.fontSize, probe.fontWeight) ? 3 : 4.5;
        const result = await measure(page, ctx, probe);
        if (!result || result.ratio >= threshold) continue;
        findings.push({
          ...at(probe),
          measured: { ratio: floorRatio(result.ratio), color: probe.color, background: result.background, method: result.method, fontSize: probe.fontSize, fontWeight: probe.fontWeight },
          expected: `tương phản ≥ ${threshold}:1${threshold === 3 ? ' (chữ lớn)' : ''}`,
          message: `Chữ "${snippet(probe.text)}" có tương phản ${floorRatio(result.ratio)}:1 trên nền ${result.method === 'pixels' ? 'ảnh' : 'phẳng'}, cần ≥ ${threshold}:1.`,
          fix: contrastFix(threshold),
        });
      }
      return findings;
    },
  },
  {
    id: 'C-A11Y-02',
    severity: 'block',
    colorDependent: true,
    async run(page, ctx) {
      const findings: RawFinding[] = [];
      for (const probe of (await textProbes(page, ctx)).filter((item) => item.kind === 'icon' && !item.decorative)) {
        const result = await measure(page, ctx, probe);
        if (!result || result.ratio >= 3) continue;
        findings.push({
          ...at(probe),
          measured: { ratio: floorRatio(result.ratio), color: probe.color, background: result.background, method: result.method },
          expected: 'tương phản icon ≥ 3:1',
          message: `Icon "${probe.text}" có tương phản ${floorRatio(result.ratio)}:1, cần ≥ 3:1.`,
          fix: `${contrastFix(3)} Icon trang trí thì đặt aria-hidden="true".`,
        });
      }

      const controls = await controlProbes(page, ctx);
      if (controls.length === 0) return findings;
      const shot = await hiddenTextShot(page, ctx);
      for (const control of controls) {
        // Ranh giới của control: viền nếu có, không thì màu nền của chính nó. Không có cả hai thì không có gì để đo.
        const edge = control.border === null ? (control.filled ? flatBackdrop(control.layers) : undefined) : parseComputedColor(control.border);
        if (!edge || !control.clip) continue;
        const ratio = worstContrast(edge, shot.ringColors(control.box, 1, 2, control.clip));
        if (ratio === undefined || ratio >= 3) continue;
        findings.push({
          ...at(control),
          measured: { ratio: floorRatio(ratio), edge: control.border === null ? 'nền' : 'viền', color: rgbHex(edge.rgb), method: 'pixels' },
          expected: 'tương phản viền control với nền quanh nó ≥ 3:1',
          message: `${control.border === null ? 'Nền' : 'Viền'} của <${control.selector}> có tương phản ${floorRatio(ratio)}:1 với nền quanh nó, cần ≥ 3:1.`,
          fix: 'Dùng viền hoặc nền token đậm hơn, ví dụ var(--color-border-strong).',
        });
      }
      return findings;
    },
  },
  {
    id: 'C-A11Y-03',
    severity: 'block',
    colorDependent: false,
    async run(page, ctx) {
      const min = ctx.deviceSpec.minTarget;
      const findings: RawFinding[] = [];
      for (const tap of await tapProbes(page, ctx)) {
        if (tap.box.width >= min - 0.5 && tap.box.height >= min - 0.5) continue;
        findings.push({
          ...at(tap),
          measured: { width: tap.box.width, height: tap.box.height },
          expected: `ô bấm ≥ ${min} × ${min}`,
          message: `Ô bấm <${tap.selector}> cỡ ${tap.box.width} × ${tap.box.height}, nhỏ hơn ${min} × ${min}.`,
          fix: `Tăng width/height hoặc padding để hộp đạt ít nhất ${min} × ${min}.`,
        });
      }
      return findings;
    },
  },
  {
    id: 'C-A11Y-04',
    severity: 'should',
    colorDependent: false,
    async run(page, ctx) {
      const findings: RawFinding[] = [];
      for (const probe of (await textProbes(page, ctx)).filter((item) => item.kind === 'text' && item.fontSize < 12)) {
        findings.push({
          ...at(probe),
          measured: probe.fontSize,
          expected: 'cỡ chữ ≥ 12',
          message: `Chữ "${snippet(probe.text)}" cỡ ${probe.fontSize} px, nhỏ hơn 12 px.`,
          fix: 'Dùng class chữ t-caption hoặc lớn hơn (cỡ ≥ 12).',
        });
      }
      return findings;
    },
  },
  {
    id: 'C-A11Y-05',
    severity: 'block',
    colorDependent: false,
    async run(page, ctx) {
      const findings: RawFinding[] = [];
      for (const tap of (await tapProbes(page, ctx)).filter((item) => item.iconOnly && item.ariaLabel === '')) {
        findings.push({
          ...at(tap),
          measured: { 'aria-label': null },
          expected: 'nút chỉ có icon phải có aria-label',
          message: `Nút <${tap.selector}> chỉ có icon nhưng không có aria-label.`,
          fix: 'Thêm aria-label mô tả hành động, ví dụ aria-label="Thoát bài thi". Tên ligature của icon không tính là nhãn.',
        });
      }
      return findings;
    },
  },
  {
    id: 'C-A11Y-06',
    severity: 'should',
    colorDependent: false,
    async run(page, ctx) {
      const taps = await tapProbes(page, ctx);
      const findings: RawFinding[] = [];
      for (const [index, a] of taps.entries()) {
        for (const b of taps.slice(index + 1)) {
          if (contains(a.box, b.box) || contains(b.box, a.box)) continue;
          const dx = Math.max(0, a.box.x - (b.box.x + b.box.width), b.box.x - (a.box.x + a.box.width));
          const dy = Math.max(0, a.box.y - (b.box.y + b.box.height), b.box.y - (a.box.y + a.box.height));
          // Chồng lên nhau là việc của C-LAYOUT-03.
          const overlapping = overlaps(a.box, b.box);
          const gap = Math.round(Math.hypot(dx, dy) * 100) / 100;
          if (overlapping || gap >= 8 - 0.5) continue;
          findings.push({
            ...at(a),
            measured: { gap, with: b.node ?? b.selector },
            expected: 'hai ô bấm cách nhau ≥ 8',
            message: `Ô bấm <${a.selector}> cách <${b.selector}>${b.node ? ` (${b.node})` : ''} ${gap} px, cần ≥ 8 px.`,
            fix: 'Tăng gap giữa hai ô bấm lên ít nhất var(--space-8).',
          });
        }
      }
      return findings;
    },
  },
];
