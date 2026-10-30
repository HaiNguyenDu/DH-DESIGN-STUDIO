import { describe, expect, it } from 'vitest';
import { APP_CSP, appCsp, FRAME_CSP, maskToken, redactUrl } from '../src/common/security.js';

const directives = (csp: string) =>
  new Map(
    csp
      .split(';')
      .map((d) => d.trim().split(/\s+/))
      .filter((d) => d[0])
      .map(([name, ...values]) => [name!, values]),
  );

describe('security', () => {
  it('AC7: FRAME_CSP đúng chuỗi docs/04 mục 4', () => {
    expect(FRAME_CSP).toBe(
      "default-src 'self'; img-src 'self' data:; font-src 'self'; style-src 'self' 'unsafe-inline'",
    );
  });

  it('AC7: APP_CSP có frame-src chỉ là origin frame', () => {
    expect(directives(APP_CSP).get('frame-src')).toEqual(['http://127.0.0.1:4318']);
    expect(directives(appCsp('http://192.168.1.5:4318')).get('frame-src')).toEqual(['http://192.168.1.5:4318']);
  });

  it('AC7: che token, chỉ giữ tối đa 4 ký tự đầu', () => {
    const token = 'AbCdEfGhIjKlMnOpQrStUvWxYz012345';
    expect(maskToken(token)).toBe('AbCd…');
    for (const key of ['t', 'token']) {
      const q = redactUrl(`/m/ws/p?${key}=${token}&x=1`);
      expect(q).not.toContain(token.slice(0, 5));
      expect(q).toContain(`${key}=AbCd…&x=1`);
    }
    expect(redactUrl('/__lan/ws/p/screens/S07/index.html')).toBe('/__lan/ws/p/screens/S07/index.html');
  });
});
