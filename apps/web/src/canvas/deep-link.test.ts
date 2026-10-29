import { describe, expect, it } from 'vitest';
import { cameraFromView, parseDeepLink, serializeDeepLink, viewOf } from './deep-link.js';

describe('deep link', () => {
  it('ghi rồi đọc lại ra cùng frame, camera và theme', () => {
    const query = serializeDeepLink({ frame: 'S07', view: { z: 0.3712, cx: 1716.4, cy: 420 }, theme: 'dark' });
    expect(parseDeepLink(new URLSearchParams(query))).toEqual({ frame: 'S07', view: { z: 0.3712, cx: 1716.4, cy: 420 }, theme: 'dark' });
  });

  it('bỏ qua giá trị sai: camera thiếu hoặc không phải số, theme lạ', () => {
    expect(parseDeepLink(new URLSearchParams('z=0.5&cx=10'))).toEqual({});
    expect(parseDeepLink(new URLSearchParams('z=abc&cx=1&cy=2'))).toEqual({});
    expect(parseDeepLink(new URLSearchParams('theme=blue'))).toEqual({});
  });

  it('zoom trong URL bị kẹp trong [2%, 800%]', () => {
    expect(parseDeepLink(new URLSearchParams('z=100&cx=0&cy=0')).view?.z).toBe(8);
  });

  it('tâm viewport không phụ thuộc cỡ cửa sổ: đổi cỡ thì camera đổi nhưng điểm giữa vẫn là điểm thế giới đó', () => {
    const view = viewOf({ x: -100, y: 50, z: 0.5 }, { width: 800, height: 600 });
    expect(view).toEqual({ z: 0.5, cx: 1000, cy: 500 });
    const larger = cameraFromView(view, { width: 1600, height: 1000 });
    expect(viewOf(larger, { width: 1600, height: 1000 })).toEqual(view);
  });
});
