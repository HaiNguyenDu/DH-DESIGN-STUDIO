import { describe, expect, it } from 'vitest';
import { placePopover } from './popover-place.js';

const viewport = { width: 880, height: 852 };
const popover = { width: 336, height: 300 };

describe('placePopover', () => {
  it('bên phải ghim, cách 20 px, đỉnh lệch lên 12 px', () => {
    expect(placePopover({ x: 100, y: 200 }, popover, viewport)).toEqual({ x: 120, y: 188 });
  });

  it('hết chỗ bên phải thì sang trái ghim', () => {
    expect(placePopover({ x: 800, y: 200 }, popover, viewport)).toEqual({ x: 800 - 20 - 336, y: 188 });
  });

  it('không tràn đáy: đẩy lên cho vừa, cách đáy 8 px', () => {
    expect(placePopover({ x: 100, y: 800 }, popover, viewport).y).toBe(852 - 8 - 300);
  });

  it('không tràn đỉnh và mép trái', () => {
    expect(placePopover({ x: 4, y: 0 }, popover, viewport)).toEqual({ x: 24, y: 8 });
    expect(placePopover({ x: 500, y: 100 }, { width: 600, height: 100 }, viewport).x).toBe(8);
  });
});
