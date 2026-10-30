import { describe, expect, it } from 'vitest';
import { vi } from './vi.js';

/** Mọi chuỗi trong `vi`: chuỗi thường lấy giá trị, hàm lấy mã nguồn (mẫu chuỗi nằm trong thân hàm). */
function collect(value: unknown, path: string, out: Array<{ path: string; text: string }>): void {
  if (typeof value === 'string') out.push({ path, text: value });
  else if (typeof value === 'function') out.push({ path, text: value.toString() });
  else if (Array.isArray(value)) value.forEach((item, index) => collect(item, `${path}[${index}]`, out));
  else if (value && typeof value === 'object') for (const [key, item] of Object.entries(value)) collect(item, path ? `${path}.${key}` : key, out);
}

const strings: Array<{ path: string; text: string }> = [];
collect(vi, '', strings);

const offenders = (test: (text: string) => boolean) => strings.filter((entry) => test(entry.text)).map((entry) => entry.path);

describe('vi.ts (AC34)', () => {
  it('có chuỗi để quét', () => {
    expect(strings.length).toBeGreaterThan(100);
  });

  it('không có gạch dài "—"', () => {
    expect(offenders((text) => text.includes('—'))).toEqual([]);
  });

  it('không có emoji', () => {
    expect(offenders((text) => /\p{Emoji_Presentation}|\p{Extended_Pictographic}️/u.test(text))).toEqual([]);
  });

  it('không có dấu chấm than', () => {
    // Mã nguồn của hàm có toán tử `!`, `!=`, `!==`: chỉ tính dấu `!` không đứng trước tên, `(` hay `=`.
    expect(offenders((text) => /!(?![=\w(!.[])/.test(text))).toEqual([]);
  });

  it('dùng "Góp ý", không dùng "Comment" hay "bình luận"', () => {
    expect(offenders((text) => /comment|bình luận/i.test(text))).toEqual([]);
    expect(vi.canvas.modeComment).toBe('Góp ý');
  });
});
