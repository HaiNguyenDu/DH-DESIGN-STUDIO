import { describe, expect, it } from 'vitest';
import type { ReviewFix, ReviewFrame, ReviewRoundFrame, ReviewRoundSummary, ReviewScores } from '@studio/contract';
import { CRITERIA, formatAverage, formatDate, groupFixes, openCounts, parseReviewPage, overviewPageId, reviewPageId, summarizeRound } from './summary.js';

const scores = (values: number[]): ReviewScores => Object.fromEntries(CRITERIA.map((criterion, index) => [criterion, values[index]])) as ReviewScores;

const fix = (id: string, severity: ReviewFix['severity'], status: ReviewFix['status']): ReviewFix => ({ id, severity, status, node: 'S07.timer', problem: 'p', proposal: 'q' });

function frame(id: string, review: { scores: number[]; verdict: ReviewFrame['verdict']; fixes?: ReviewFix[] } | null): ReviewRoundFrame {
  const fixes = review?.fixes ?? [];
  const counts = Object.fromEntries(
    (['blocker', 'should', 'polish'] as const).map((severity) => [
      severity,
      Object.fromEntries((['open', 'fixed', 'verified'] as const).map((status) => [status, fixes.filter((item) => item.severity === severity && item.status === status).length])),
    ]),
  ) as ReviewRoundFrame['fixes'];
  return {
    frame: id,
    review: review && { schemaVersion: 1, frame: id, frameVersion: 'a1b2c3d4e5f6', reviewer: 'reviewer-theory', scores: scores(review.scores), verdict: review.verdict, fixes },
    fixes: counts,
    snapshots: [],
  };
}

const round = (frames: ReviewRoundFrame[]): ReviewRoundSummary => ({ round: 2, status: 'open', startedAt: '2026-10-28T12:00:00+07:00', rules: [], frames });

describe('summarizeRound', () => {
  // Số liệu của mockup review-overview: S01, S02 PASS; S07 và S07@het-gio REVISE.
  const sample = round([
    frame('S01', { scores: [5, 4, 5, 4, 4, 4, 4, 5], verdict: 'PASS', fixes: [fix('F1', 'polish', 'open')] }),
    frame('S02', { scores: [4, 4, 5, 4, 4, 5, 5, 4], verdict: 'PASS' }),
    frame('S07', {
      scores: [4, 3, 4, 5, 3, 3, 4, 3],
      verdict: 'REVISE',
      fixes: [fix('F1', 'blocker', 'open'), fix('F2', 'blocker', 'fixed'), fix('F3', 'should', 'open'), fix('F4', 'should', 'verified'), fix('F5', 'polish', 'open')],
    }),
    frame('S07@het-gio', { scores: [5, 3, 4, 5, 3, 4, 3, 4], verdict: 'REVISE', fixes: [fix('F1', 'should', 'open'), fix('F2', 'should', 'open')] }),
    frame('S08', null),
  ]);

  it('đếm PASS, REVISE và chưa chấm', () => {
    const summary = summarizeRound(sample);
    expect(summary).toMatchObject({ total: 5, pass: 2, revise: 2, unscored: 1 });
  });

  it('điểm trung bình từng tiêu chí chỉ tính màn đã chấm, theo thứ tự rubric', () => {
    const summary = summarizeRound(sample);
    expect(summary.averages.map((item) => item.criterion)).toEqual([...CRITERIA]);
    expect(summary.averages.map((item) => item.value)).toEqual([4.5, 3.5, 4.5, 4.5, 3.5, 4, 4, 4]);
  });

  it('mục sửa còn mở theo mức, bỏ mục đã sửa và đã xác nhận', () => {
    expect(summarizeRound(sample).open).toEqual({ blocker: 1, should: 3, polish: 2, total: 6 });
  });

  it('màn REVISE kèm điểm thấp nhất (tiêu chí đầu tiên) và số mục còn mở', () => {
    expect(summarizeRound(sample).revised).toEqual([
      { frame: 'S07', lowest: { criterion: 'layout', score: 3 }, open: 3 },
      { frame: 'S07@het-gio', lowest: { criterion: 'layout', score: 3 }, open: 2 },
    ]);
  });

  it('vòng chưa có màn nào được chấm: trung bình là null', () => {
    const summary = summarizeRound(round([frame('S01', null), frame('S02', null)]));
    expect(summary).toMatchObject({ total: 2, pass: 0, revise: 0, unscored: 2, open: { total: 0 } });
    expect(summary.averages.every((item) => item.value === null)).toBe(true);
  });

  it('đếm theo verdict đã tính lại của server, không theo điểm', () => {
    // Mọi điểm ≥ 4 nhưng còn blocker mở: server trả REVISE.
    const summary = summarizeRound(round([frame('S01', { scores: [4, 4, 4, 4, 4, 4, 4, 4], verdict: 'REVISE', fixes: [fix('F1', 'blocker', 'open')] })]));
    expect(summary).toMatchObject({ pass: 0, revise: 1 });
    expect(summary.revised[0]?.lowest).toEqual({ criterion: 'hierarchy', score: 4 });
  });
});

describe('định dạng theo vi', () => {
  it('điểm trung bình một chữ số thập phân, dấu phẩy', () => {
    expect(formatAverage(4.5)).toBe('4,5');
    expect(formatAverage(4)).toBe('4,0');
    expect(formatAverage(3.25)).toBe('3,3');
    expect(formatAverage(13 / 3)).toBe('4,3');
  });

  it('ngày bắt đầu vòng dạng dd/mm/yyyy', () => {
    expect(formatDate('2026-10-28T12:00:00+07:00')).toBe('28/10/2026');
  });
});

describe('groupFixes', () => {
  it('nhóm theo mức blocker → should → polish, bỏ nhóm rỗng, giữ thứ tự trong file', () => {
    const groups = groupFixes([fix('F1', 'polish', 'open'), fix('F2', 'blocker', 'open'), fix('F3', 'blocker', 'verified')]);
    expect(groups.map((group) => [group.severity, group.fixes.map((item) => item.id)])).toEqual([
      ['blocker', ['F2', 'F3']],
      ['polish', ['F1']],
    ]);
  });
});

describe('openCounts', () => {
  it('chỉ lấy số mục open của từng mức', () => {
    expect(openCounts(frame('S07', { scores: [3, 3, 3, 3, 3, 3, 3, 3], verdict: 'REVISE', fixes: [fix('F1', 'blocker', 'open'), fix('F2', 'should', 'fixed')] }))).toEqual({ blocker: 1, should: 0, polish: 0 });
  });
});

describe('page của vòng review', () => {
  it('mã page và phân tích ngược', () => {
    expect(reviewPageId(2)).toBe('review-2');
    expect(overviewPageId(2)).toBe('overview-2');
    expect(parseReviewPage('review-12')).toEqual({ round: 12, overview: false });
    expect(parseReviewPage('overview-2')).toEqual({ round: 2, overview: true });
    expect(parseReviewPage('design')).toBeNull();
    expect(parseReviewPage('system')).toBeNull();
  });
});
