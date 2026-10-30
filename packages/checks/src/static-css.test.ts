import { describe, expect, it } from 'vitest';
import { findContractViolations, findCssUrls, isNetworkUrl, type CssSource } from './static-css.js';
import { resolveTokens } from './tokens.js';

const sheet = (css: string, context: CssSource['context'] = 'stylesheet'): CssSource => ({ origin: 'file', file: 'screens/S01/screen.css', css, context });

describe('findCssUrls', () => {
  it('bắt url(https://…) trong @font-face không được dùng tới', () => {
    const urls = findCssUrls(sheet('@font-face { font-family: "Unused"; src: url(https://fonts.example.com/unused.woff2) format("woff2"); }'));
    expect(urls).toEqual([expect.objectContaining({ url: 'https://fonts.example.com/unused.woff2', where: 'font-face', property: 'src' })]);
    expect(isNetworkUrl(urls[0]?.url ?? '')).toBe(true);
  });

  it('bắt url() trong khai báo thường, @import và style=""', () => {
    expect(findCssUrls(sheet('.a { background-image: url("//cdn.example.com/a.jpg"); }')).map((entry) => entry.url)).toEqual(['//cdn.example.com/a.jpg']);
    expect(findCssUrls(sheet('@import "https://example.com/x.css"; @import url(local.css);')).map((entry) => [entry.url, entry.where])).toEqual([
      ['https://example.com/x.css', 'import'],
      ['local.css', 'import'],
    ]);
    expect(findCssUrls(sheet('background-image: url(https://example.com/a.png)', 'declarationList')).map((entry) => entry.url)).toEqual(['https://example.com/a.png']);
  });

  it('không coi tài nguyên trong project, data: và blob: là mạng', () => {
    for (const url of ['../../system/fonts/a.woff2', 'images/cover/a.jpg', 'data:image/png;base64,AAAA', 'blob:abc']) expect(isNetworkUrl(url)).toBe(false);
    for (const url of ['https://a.com/x', 'http://a.com/x', '//a.com/x', 'ftp://a.com/x']) expect(isNetworkUrl(url)).toBe(true);
  });
});

describe('findContractViolations', () => {
  it('bắt media query, position: sticky và margin âm', () => {
    const found = findContractViolations(
      sheet('.a { position: sticky; top: 0 } .b { margin-top: -8px } .c { margin: 0 -4px } @media (min-width: 400px) { .d { gap: 4px } }'),
    );
    expect(found.map((violation) => violation.kind)).toEqual(['position', 'negative-margin', 'negative-margin', 'media-query']);
    expect(found[0]).toMatchObject({ selector: '.a', property: 'position', value: 'sticky', line: 1 });
  });

  it('bắt trong style="" và các vi phạm còn lại của mục 6.3', () => {
    expect(findContractViolations(sheet('margin-left: -8px', 'declarationList')).map((violation) => violation.kind)).toEqual(['negative-margin']);
    expect(findContractViolations(sheet('.a { position: fixed } .b { text-transform: uppercase } .c { font-size: 5vw } .d { font-size: 120% }')).map((violation) => violation.kind)).toEqual([
      'position',
      'text-transform',
      'font-size-unit',
      'font-size-unit',
    ]);
  });

  it('không báo CSS được phép', () => {
    const css = `.a { display: flex; gap: var(--space-8); padding: var(--space-12); position: relative; margin: 0 var(--space-4); }
.b { position: absolute; margin-top: calc(var(--space-4) - 2px); text-transform: none; font-size: var(--type-body-font-size); }
.c { font-size: 16px }`;
    expect(findContractViolations(sheet(css))).toEqual([]);
  });
});

describe('resolveTokens', () => {
  const css = `:root { --space-8: 8px; --color-border-strong: #111111 }
:root[data-theme="light"] { --color-text-primary: #1F1D1A }
:root[data-theme="dark"] { --color-text-primary: #F6F4F0; --color-border-strong: #EEEEEE }
.x { --color-text-primary: red }`;

  it('gộp biến chung với biến của theme, biến theme thắng', () => {
    expect(Object.fromEntries(resolveTokens(css, 'light').vars)).toEqual({ '--space-8': '8px', '--color-border-strong': '#111111', '--color-text-primary': '#1F1D1A' });
    expect(Object.fromEntries(resolveTokens(css, 'dark').vars)).toEqual({ '--space-8': '8px', '--color-border-strong': '#EEEEEE', '--color-text-primary': '#F6F4F0' });
  });
});
