import { describe, expect, it } from 'vitest';
import { validateTokenBundle } from './index.js';

const srgb = (components: [number, number, number], hex: string) => ({ colorSpace: 'srgb', components, hex });
const ext = () => ({ 'studio.contract': { schemaVersion: 1 } });

/** Bundle hợp lệ tối thiểu, hai theme. Mỗi test sao chép rồi bẻ một chỗ. */
const validBundle = () => ({
  themes: ['light', 'dark'],
  resolver: {
    version: '2025.10',
    sets: { base: { sources: [{ $ref: 'tokens.json' }] } },
    modifiers: {
      theme: {
        default: 'light',
        contexts: { light: [{ $ref: 'themes/light.tokens.json' }], dark: [{ $ref: 'themes/dark.tokens.json' }] },
      },
    },
    resolutionOrder: [{ $ref: '#/sets/base' }, { $ref: '#/modifiers/theme' }],
    $extensions: ext(),
  },
  base: {
    $extensions: ext(),
    color: { white: { $type: 'color', $value: srgb([1, 1, 1], '#FFFFFF') }, black: { $type: 'color', $value: srgb([0, 0, 0], '#000000') } },
    space: { 4: { $type: 'dimension', $value: { value: 4, unit: 'px' } } },
  },
  themeFiles: {
    light: { $extensions: ext(), color: { bg: { $type: 'color', $value: '{color.white}' } } },
    dark: { $extensions: ext(), color: { bg: { $type: 'color', $value: '{color.black}' } } },
  },
});
type Bundle = ReturnType<typeof validBundle>;

const check = (mutate?: (bundle: Bundle) => void) => {
  const bundle = validBundle();
  mutate?.(bundle);
  return validateTokenBundle(bundle);
};
const paths = (result: ReturnType<typeof check>) => (result.success ? [] : result.error.issues.map((issue) => issue.path.join('.')));

describe('AC6: luật hợp đồng token', () => {
  it('bundle nền hợp lệ', () => {
    expect(check().success).toBe(true);
  });

  describe('màu là srgb', () => {
    it('đúng: srgb', () => expect(check().success).toBe(true));
    it('sai: display-p3', () => {
      const result = check((b) => { (b.base.color.white.$value as Record<string, unknown>).colorSpace = 'display-p3'; });
      expect(result.success).toBe(false);
    });
  });

  describe('hex bắt buộc', () => {
    it('đúng: có hex', () => expect(check().success).toBe(true));
    it('sai: thiếu hex', () => {
      const result = check((b) => { delete (b.base.color.white.$value as Record<string, unknown>).hex; });
      expect(result.success).toBe(false);
    });
  });

  describe('hex khớp components', () => {
    it('đúng: #808080 cho 0.5 (round(127.5) = 128)', () => {
      expect(check((b) => { b.base.color.white.$value = srgb([0.5, 0.5, 0.5], '#808080'); }).success).toBe(true);
    });
    it('sai: hex lệch components, lỗi ở path .hex', () => {
      const result = check((b) => { b.base.color.white.$value = srgb([1, 1, 1], '#FFFFFE'); });
      expect(result.success).toBe(false);
      expect(paths(result).some((path) => path.endsWith('$value.hex'))).toBe(true);
    });
  });

  describe('kích thước chỉ dùng px', () => {
    it('đúng: px', () => expect(check().success).toBe(true));
    it('sai: rem', () => {
      expect(check((b) => { b.base.space[4].$value = { value: 1, unit: 'rem' } as never; }).success).toBe(false);
    });
  });

  describe('$type có trên mọi token', () => {
    it('đúng: token đủ $type', () => expect(check().success).toBe(true));
    it('sai: token thiếu $type', () => {
      const result = check((b) => { delete (b.base.color.white as Record<string, unknown>).$type; });
      expect(result.success).toBe(false);
    });
  });

  describe('alias chỉ dạng "{a.b.c}"', () => {
    it('đúng: "{color.white}"', () => expect(check().success).toBe(true));
    it.each(['color.white', '{color.white', '{color..white}', '{}', '$ref:color.white'])('sai: %s', (alias) => {
      expect(check((b) => { b.themeFiles.light.color.bg.$value = alias; }).success).toBe(false);
    });
    it('sai: object { $ref } thay cho alias', () => {
      expect(check((b) => { b.themeFiles.light.color.bg.$value = { $ref: '#/color/white' } as never; }).success).toBe(false);
    });
  });

  describe('resolver version "2025.10"', () => {
    it('đúng: 2025.10', () => expect(check().success).toBe(true));
    it('sai: 2024.01', () => {
      expect(check((b) => { b.resolver.version = '2024.01'; }).success).toBe(false);
    });
  });

  describe('khoá contexts bằng project.themes', () => {
    it('đúng: contexts light và dark cho themes light, dark', () => expect(check().success).toBe(true));
    it('sai: thiếu context dark', () => {
      const result = check((b) => { delete (b.resolver.modifiers.theme.contexts as Record<string, unknown>).dark; });
      expect(result.success).toBe(false);
      expect(paths(result)).toContain('resolver.modifiers.theme.contexts');
    });
  });

  describe('default thuộc themes', () => {
    it('đúng: default light với themes light, dark', () => expect(check().success).toBe(true));
    it('sai: default dark khi project chỉ có light', () => {
      const result = check((b) => {
        (b as { themes: string[] }).themes = ['light'];
        b.resolver.modifiers.theme.default = 'dark';
        delete (b.resolver.modifiers.theme.contexts as Record<string, unknown>).dark;
        delete (b.themeFiles as Record<string, unknown>).dark;
      });
      expect(paths(result)).toContain('resolver.modifiers.theme.default');
    });
  });

  describe('mọi file theme cùng tập đường dẫn', () => {
    it('đúng: light và dark cùng có color.bg', () => expect(check().success).toBe(true));
    it('sai: dark thiếu token có ở light', () => {
      const result = check((b) => { (b.themeFiles.dark.color as Record<string, unknown>) = {}; });
      expect(result.success).toBe(false);
      expect(paths(result)).toContain('themeFiles.dark.color.bg');
    });
    it('sai: dark thừa token không có ở light', () => {
      const result = check((b) => { (b.themeFiles.dark.color as Record<string, unknown>).extra = { $type: 'color', $value: '{color.black}' }; });
      expect(paths(result)).toContain('themeFiles.dark.color.extra');
    });
  });

  describe('mọi file theme cùng $type', () => {
    it('đúng: cùng $type color', () => expect(check().success).toBe(true));
    it('sai: dark đổi color.bg thành dimension', () => {
      const result = check((b) => { (b.themeFiles.dark.color as Record<string, unknown>).bg = { $type: 'dimension', $value: '{space.4}' }; });
      expect(result.success).toBe(false);
      expect(paths(result)).toContain('themeFiles.dark.color.bg.$type');
    });
  });

  describe('project một theme không khai modifiers', () => {
    const singleTheme = (b: Bundle, withModifiers: boolean) => {
      (b as { themes: string[] }).themes = ['light'];
      delete (b.themeFiles as Record<string, unknown>).dark;
      const resolver = b.resolver as Record<string, unknown>;
      resolver.sets = { base: { sources: [{ $ref: 'tokens.json' }] }, theme: { sources: [{ $ref: 'themes/light.tokens.json' }] } };
      resolver.resolutionOrder = [{ $ref: '#/sets/base' }, { $ref: '#/sets/theme' }];
      if (withModifiers) {
        (b.resolver.modifiers.theme.contexts as Record<string, unknown>) = { light: [{ $ref: 'themes/light.tokens.json' }] };
      } else delete resolver.modifiers;
    };
    it('đúng: một theme, dùng set "theme", không modifiers', () => {
      expect(check((b) => singleTheme(b, false)).success).toBe(true);
    });
    it('sai: một theme mà vẫn khai modifiers', () => {
      const result = check((b) => singleTheme(b, true));
      expect(result.success).toBe(false);
      expect(paths(result)).toContain('resolver.modifiers');
    });
  });
});
