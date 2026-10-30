import { describe, expect, it } from 'vitest';
import { computeVerdict, type ReviewFix, type ReviewScores } from './review.js';

const ALL_FOUR: ReviewScores = { hierarchy: 4, layout: 4, consistency: 4, antiAi: 4, specUx: 4, accessibility: 4, realism: 4, polish: 4 };

const fix = (severity: ReviewFix['severity'], status: ReviewFix['status']) => ({ severity, status });

describe('AC14: computeVerdict', () => {
  it('mọi điểm ≥ 4 và không có fix: PASS', () => {
    expect(computeVerdict(ALL_FOUR, [])).toBe('PASS');
    expect(computeVerdict({ ...ALL_FOUR, hierarchy: 5, polish: 5 }, [])).toBe('PASS');
  });

  it.each(Object.keys(ALL_FOUR))('một điểm 3 (%s): REVISE', (key) => {
    expect(computeVerdict({ ...ALL_FOUR, [key]: 3 }, [])).toBe('REVISE');
  });

  it('blocker còn open: REVISE', () => {
    expect(computeVerdict(ALL_FOUR, [fix('blocker', 'open')])).toBe('REVISE');
  });

  it('blocker đã fixed hoặc verified: PASS', () => {
    expect(computeVerdict(ALL_FOUR, [fix('blocker', 'fixed')])).toBe('PASS');
    expect(computeVerdict(ALL_FOUR, [fix('blocker', 'verified')])).toBe('PASS');
  });

  it('should hay polish còn open không chặn PASS', () => {
    expect(computeVerdict(ALL_FOUR, [fix('should', 'open'), fix('polish', 'open')])).toBe('PASS');
  });

  it('điểm thấp vẫn REVISE dù mọi fix đã verified', () => {
    expect(computeVerdict({ ...ALL_FOUR, layout: 1 }, [fix('blocker', 'verified')])).toBe('REVISE');
  });
});
