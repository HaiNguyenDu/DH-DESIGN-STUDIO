import { describe, expect, it } from 'vitest';
import { formatFull } from './time.js';

describe('formatFull', () => {
  it('giờ, phút, ngày, tháng, năm theo giờ máy, có đệm số 0', () => {
    expect(formatFull(new Date(2026, 9, 29, 14, 31).toISOString())).toBe('14:31, 29/10/2026');
    expect(formatFull(new Date(2026, 0, 5, 7, 4).toISOString())).toBe('07:04, 05/01/2026');
  });
});
