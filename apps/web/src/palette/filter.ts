export type PaletteGroup = 'screens' | 'commands' | 'projects';

export interface PaletteItem {
  id: string;
  group: PaletteGroup;
  /** Mã màn (S07), chỉ có ở nhóm màn. */
  code?: string;
  name: string;
  /** Chữ phụ bên phải: tên section hoặc workspace. */
  meta?: string;
  /** Gợi ý phím tắt của lệnh. */
  keys?: string;
  run: () => void;
}

/** Bỏ dấu tiếng Việt và hạ chữ thường, để "thi thu" khớp "Thi thử". */
export const fold = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();

const GROUP_ORDER: PaletteGroup[] = ['screens', 'commands', 'projects'];

const haystack = (item: PaletteItem) => fold([item.code, item.name, item.meta].filter(Boolean).join(' '));

/** Mọi từ trong truy vấn phải xuất hiện (không phân biệt dấu); kết quả giữ thứ tự nhóm Màn, Lệnh, Project. */
export function filterItems(items: readonly PaletteItem[], query: string): PaletteItem[] {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  const matched = items.filter((item) => {
    const text = haystack(item);
    return terms.every((term) => text.includes(term));
  });
  return GROUP_ORDER.flatMap((group) => matched.filter((item) => item.group === group));
}

/** Tách chữ thành đoạn thường và đoạn khớp truy vấn đầu tiên (để tô đậm). */
export function highlight(text: string, query: string): Array<{ text: string; hit: boolean }> {
  const term = fold(query).split(/\s+/).find(Boolean);
  if (!term) return [{ text, hit: false }];
  // fold có thể đổi độ dài chuỗi, nên tìm trên từng ký tự để giữ chỉ số khớp với `text`.
  const folded = Array.from(text, (char) => fold(char));
  const flat = folded.join('');
  const start = flat.indexOf(term);
  if (start === -1) return [{ text, hit: false }];
  let offset = 0;
  let from = -1;
  let to = -1;
  folded.forEach((piece, index) => {
    if (from === -1 && offset + piece.length > start) from = index;
    offset += piece.length;
    if (to === -1 && offset >= start + term.length) to = index + 1;
  });
  const chars = Array.from(text);
  return [
    { text: chars.slice(0, from).join(''), hit: false },
    { text: chars.slice(from, to).join(''), hit: true },
    { text: chars.slice(to).join(''), hit: false },
  ].filter((part) => part.text !== '');
}
