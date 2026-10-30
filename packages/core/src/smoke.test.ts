import { describe, expect, it } from 'vitest';
import * as core from './index.js';

describe('khung monorepo', () => {
  it('nạp được package core dưới ESM', () => {
    expect(core).toBeTypeOf('object');
  });
});
