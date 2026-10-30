import type { ReviewRoundSummary } from '@studio/contract';

/** Ba kiểu so sánh, theo thứ tự phím 1, 2, 3. */
export const COMPARE_MODES = ['side', 'slider', 'diff'] as const;
export type CompareMode = (typeof COMPARE_MODES)[number];

/** Phím 1/2/3 (không kèm phím bổ trợ) đổi kiểu so sánh. */
export function compareModeForKey(event: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean }): CompareMode | null {
  if (event.metaKey || event.ctrlKey || event.altKey) return null;
  return COMPARE_MODES[['1', '2', '3'].indexOf(event.key)] ?? null;
}

/** Một phiên bản chọn được: `index` đánh số từ 1 theo thứ tự xuất hiện; `round` là vòng đầu tiên chốt ảnh của nó, `null` là phiên bản hiện tại chưa chốt. */
export interface VersionOption {
  version: string;
  index: number;
  round: number | null;
}

/** Các phiên bản của frame: ảnh chốt của từng vòng (vòng tăng dần), rồi phiên bản hiện tại nếu chưa chốt ở vòng nào. */
export function compareVersions(rounds: readonly ReviewRoundSummary[], frame: string, current: string | undefined): VersionOption[] {
  const options: VersionOption[] = [];
  const add = (version: string, round: number | null) => {
    if (!options.some((option) => option.version === version)) options.push({ version, index: options.length + 1, round });
  };
  for (const round of rounds) {
    for (const snapshot of round.frames.find((item) => item.frame === frame)?.snapshots ?? []) add(snapshot.version, round.round);
  }
  if (current) add(current, null);
  return options;
}

/** Cặp mặc định: `b` là phiên bản hiện tại (không biết thì phiên bản cuối), `a` là ảnh chốt của vòng gần nhất khác `b`. */
export function defaultPair(options: readonly VersionOption[], current: string | undefined): { a: string; b: string } | null {
  const b = options.find((option) => option.version === current) ?? options.at(-1);
  if (!b) return null;
  const before = options.filter((option) => option.version !== b.version && option.round !== null).sort((x, y) => (y.round ?? 0) - (x.round ?? 0) || y.index - x.index)[0];
  return { a: (before ?? b).version, b: b.version };
}

const PERCENT_FORMAT = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** % điểm ảnh khác, một chữ số thập phân với dấu phẩy: `3,4%`. Khác rất ít hay gần hết thì không làm tròn thành 0 hay 100. */
export function formatPercent(value: number): string {
  if (value <= 0) return '0%';
  if (value >= 100) return '100%';
  if (value < 0.05) return `<${PERCENT_FORMAT.format(0.1)}%`;
  if (value >= 99.95) return `>${PERCENT_FORMAT.format(99.9)}%`;
  return `${PERCENT_FORMAT.format(value)}%`;
}

export interface Size {
  width: number;
  height: number;
}

/** Kích thước hiển thị của frame `size` trong khung `box`: giữ tỉ lệ, không phóng quá 100%. */
export function fitSize(box: Size, size: Size): Size {
  if (size.width <= 0 || size.height <= 0) return { width: 0, height: 0 };
  const scale = Math.max(0, Math.min(1, box.width / size.width, box.height / size.height));
  return { width: Math.round(size.width * scale), height: Math.round(size.height * scale) };
}

/** Vị trí vạch Thanh trượt theo phần trăm, giới hạn trong 0–100. */
export const clampPosition = (value: number): number => Math.min(100, Math.max(0, value));
