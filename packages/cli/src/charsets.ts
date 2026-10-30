const ASCII = Array.from({ length: 0x7e - 0x21 + 1 }, (_, index) => String.fromCharCode(0x21 + index));
const TYPOGRAPHY = ['‘', '’', '“', '”', '–', '—', '…'];

// Nguyên âm tiếng Việt × 5 dấu thanh (huyền, hỏi, ngã, sắc, nặng), gộp về dạng dựng sẵn: ầ, ẫ, ặ, ở, ữ…
const VI_VOWELS = 'aăâeêioôơuưyAĂÂEÊIOÔƠUƯY';
const VI_TONES = ['̀', '̉', '̃', '́', '̣'];

const vietnamese = (): string[] => [
  ...ASCII,
  ...TYPOGRAPHY,
  '₫',
  'đ',
  'Đ',
  ...[...VI_VOWELS].flatMap((vowel) => [vowel, ...VI_TONES.map((tone) => (vowel + tone).normalize('NFC'))]),
];

/** Bộ ký tự font phải phủ theo `contentLanguage`. `vi` gồm đủ dấu chồng; ngôn ngữ khác tạm lấy Latin cơ bản. */
export function charsetFor(language: string): { name: string; chars: string[] } {
  const base = language.split('-')[0] ?? language;
  return base === 'vi' ? { name: 'tiếng Việt', chars: [...new Set(vietnamese())] } : { name: 'Latin cơ bản', chars: [...ASCII, ...TYPOGRAPHY] };
}
