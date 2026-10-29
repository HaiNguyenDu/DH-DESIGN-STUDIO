/** Tên thành slug `a-z0-9-`: bỏ dấu tiếng Việt, đ thành d, gộp mọi ký tự khác thành một "-", bỏ "-" đầu cuối. */
export function slugify(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
