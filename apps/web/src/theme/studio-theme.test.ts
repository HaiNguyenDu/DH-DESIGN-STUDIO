import { describe, expect, it } from 'vitest';
import { STORAGE_KEY, THEME_ATTRIBUTE, applyStudioTheme, readPreference, resolveStudioTheme, savePreference } from './studio-theme.js';

describe('theme của Studio', () => {
  it('"theo hệ thống" lấy theo prefers-color-scheme; lựa chọn rõ ràng thì giữ nguyên', () => {
    expect(resolveStudioTheme('system', true)).toBe('dark');
    expect(resolveStudioTheme('system', false)).toBe('light');
    expect(resolveStudioTheme('light', true)).toBe('light');
    expect(resolveStudioTheme('dark', false)).toBe('dark');
  });

  it('đọc và lưu lựa chọn; giá trị lạ hoặc lưu trữ bị chặn thì về "theo hệ thống"', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value) };
    expect(readPreference(storage)).toBe('system');
    savePreference(storage, 'dark');
    expect(store.get(STORAGE_KEY)).toBe('dark');
    expect(readPreference(storage)).toBe('dark');
    store.set(STORAGE_KEY, 'xanh');
    expect(readPreference(storage)).toBe('system');
    expect(readPreference({ getItem: () => { throw new Error('chặn'); } })).toBe('system');
  });

  it('áp lên thuộc tính data-studio-theme, không phải data-theme của app được thiết kế', () => {
    const attributes: Record<string, string> = {};
    applyStudioTheme({ setAttribute: (name, value) => void (attributes[name] = value) }, 'dark');
    expect(attributes).toEqual({ [THEME_ATTRIBUTE]: 'dark' });
    expect(THEME_ATTRIBUTE).toBe('data-studio-theme');
  });
});
