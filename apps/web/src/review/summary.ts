import type { ReviewFix, ReviewRoundFrame, ReviewRoundSummary, ReviewScores } from '@studio/contract';

export type Criterion = keyof ReviewScores;

/** Thứ tự 8 tiêu chí của rubric (docs/05 mục 3). */
export const CRITERIA: readonly Criterion[] = ['hierarchy', 'layout', 'consistency', 'antiAi', 'specUx', 'accessibility', 'realism', 'polish'];
export const SEVERITIES: readonly ReviewFix['severity'][] = ['blocker', 'should', 'polish'];
/** Điểm đạt của mỗi tiêu chí. */
export const PASS_SCORE = 4;

export type SeverityCounts = Record<ReviewFix['severity'], number>;

export interface RoundSummary {
  total: number;
  pass: number;
  revise: number;
  unscored: number;
  /** Trung bình của các màn đã chấm, theo thứ tự `CRITERIA`; chưa màn nào được chấm thì `null`. */
  averages: Array<{ criterion: Criterion; value: number | null }>;
  /** Mục sửa còn `open` theo mức. */
  open: SeverityCounts & { total: number };
  /** Màn REVISE theo thứ tự trong vòng, kèm điểm thấp nhất (tiêu chí đầu tiên đạt mức thấp nhất). */
  revised: Array<{ frame: string; lowest: { criterion: Criterion; score: number }; open: number }>;
}

/** Số mục sửa còn mở của một frame theo mức. */
export const openCounts = (frame: ReviewRoundFrame): SeverityCounts => ({
  blocker: frame.fixes.blocker.open,
  should: frame.fixes.should.open,
  polish: frame.fixes.polish.open,
});

const sum = (counts: SeverityCounts): number => counts.blocker + counts.should + counts.polish;

/** Tổng hợp một vòng cho trang tổng quan: số PASS/REVISE/chưa chấm, điểm trung bình từng tiêu chí, mục sửa còn mở và màn REVISE. */
export function summarizeRound(round: ReviewRoundSummary): RoundSummary {
  const scored = round.frames.filter((frame) => frame.review !== null);
  const open: SeverityCounts = { blocker: 0, should: 0, polish: 0 };
  const revised: RoundSummary['revised'] = [];
  for (const frame of round.frames) {
    const counts = openCounts(frame);
    for (const severity of SEVERITIES) open[severity] += counts[severity];
    const review = frame.review;
    if (review?.verdict !== 'REVISE') continue;
    const lowest = CRITERIA.reduce((low, criterion) => (review.scores[criterion] < review.scores[low] ? criterion : low), CRITERIA[0] as Criterion);
    revised.push({ frame: frame.frame, lowest: { criterion: lowest, score: review.scores[lowest] }, open: sum(counts) });
  }
  return {
    total: round.frames.length,
    pass: scored.filter((frame) => frame.review?.verdict === 'PASS').length,
    revise: revised.length,
    unscored: round.frames.length - scored.length,
    averages: CRITERIA.map((criterion) => ({
      criterion,
      value: scored.length === 0 ? null : scored.reduce((total, frame) => total + (frame.review?.scores[criterion] ?? 0), 0) / scored.length,
    })),
    open: { ...open, total: sum(open) },
    revised,
  };
}

const SCORE_FORMAT = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Điểm trung bình một chữ số thập phân theo vi: `4,5`, `4,0`. */
export const formatAverage = (value: number): string => SCORE_FORMAT.format(value);

const DATE_FORMAT = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });

/** Ngày bắt đầu vòng: `28/10/2026`. */
export const formatDate = (iso: string): string => DATE_FORMAT.format(new Date(iso));

/** Fix theo mức (Chặn, Nên sửa, Gợi ý), bỏ mức không có mục nào; giữ thứ tự trong file. */
export const groupFixes = (fixes: readonly ReviewFix[]): Array<{ severity: ReviewFix['severity']; fixes: ReviewFix[] }> =>
  SEVERITIES.map((severity) => ({ severity, fixes: fixes.filter((fix) => fix.severity === severity) })).filter((group) => group.fixes.length > 0);

/** Page của vòng review trong danh sách page: `review-2` là lưới frame, `overview-2` là tổng quan vòng 2. */
export type ReviewPageId = `review-${number}` | `overview-${number}`;

export const reviewPageId = (round: number): ReviewPageId => `review-${round}`;
export const overviewPageId = (round: number): ReviewPageId => `overview-${round}`;

export function parseReviewPage(id: string): { round: number; overview: boolean } | null {
  const match = /^(review|overview)-(\d+)$/.exec(id);
  return match ? { round: Number(match[2]), overview: match[1] === 'overview' } : null;
}
