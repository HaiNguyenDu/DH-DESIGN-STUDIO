import { describe, expect, it } from 'vitest';
import { fitScale, historyReducer, parseTransition, prototypeKeyAction, resolveNav, resolveStart } from './navigation.js';

const frames = ['S01', 'S02', 'S03', 'S03@het-gio'];

describe('resolveStart (AC4)', () => {
  const flows = [{ id: 'onboarding', name: 'Onboarding', start: 'S02' }];

  it('ưu tiên frame đang chọn', () => {
    expect(resolveStart({ selected: 'S03', frameIds: frames, flows })).toBe('S03');
  });

  it('không chọn thì lấy start của luồng đầu tiên nếu frame có thật', () => {
    expect(resolveStart({ selected: null, frameIds: frames, flows })).toBe('S02');
    expect(resolveStart({ selected: null, frameIds: frames, flows: [flows[0], { id: 'b', name: 'B', start: 'S03' }] })).toBe('S02');
  });

  it('start của luồng không có thật thì lấy frame đầu theo thứ tự đọc', () => {
    expect(resolveStart({ selected: null, frameIds: frames, flows: [{ id: 'x', name: 'X', start: 'S99' }] })).toBe('S01');
  });

  it('flows thiếu hoặc hỏng coi như không có luồng', () => {
    for (const bad of [undefined, null, [], 'x', 42, {}, [null], ['S02'], [{ start: 7 }], [{}]]) {
      expect(resolveStart({ selected: null, frameIds: frames, flows: bad })).toBe('S01');
    }
  });

  it('không có frame nào thì trả null', () => {
    expect(resolveStart({ selected: null, frameIds: [], flows })).toBeNull();
    expect(resolveStart({ selected: 'S01', frameIds: [], flows })).toBeNull();
  });

  it('frame đang chọn không còn trong danh sách thì bỏ qua', () => {
    expect(resolveStart({ selected: 'S77', frameIds: frames, flows })).toBe('S02');
  });
});

describe('parseTransition (AC7)', () => {
  it('nhận 4 giá trị hợp lệ', () => {
    expect(parseTransition('slide')).toBe('slide');
    expect(parseTransition('slide-up')).toBe('slide-up');
    expect(parseTransition('fade')).toBe('fade');
    expect(parseTransition('none')).toBe('none');
  });

  it('thiếu hoặc lạ thì về slide', () => {
    expect(parseTransition(null)).toBe('slide');
    expect(parseTransition(undefined)).toBe('slide');
    expect(parseTransition('')).toBe('slide');
    expect(parseTransition('zoom')).toBe('slide');
    expect(parseTransition('FADE')).toBe('slide');
  });
});

describe('resolveNav (AC7, AC9, AC10)', () => {
  it('go: đích có trong project thì đi tới theo chiều tới', () => {
    expect(resolveNav({ target: 'S02', transition: 'fade' }, ['S01'], frames)).toEqual({ kind: 'go', target: 'S02', transition: 'fade', direction: 'forward' });
  });

  it('transition lạ hoặc thiếu thì về slide', () => {
    expect(resolveNav({ target: 'S02', transition: 'zoom' }, ['S01'], frames)).toMatchObject({ kind: 'go', transition: 'slide' });
    expect(resolveNav({ target: 'S02' }, ['S01'], frames)).toMatchObject({ kind: 'go', transition: 'slide' });
  });

  it('back: về mục trước theo chiều lùi', () => {
    expect(resolveNav({ target: 'back', transition: 'slide-up' }, ['S01', 'S02', 'S03'], frames)).toEqual({ kind: 'back', target: 'S02', transition: 'slide-up', direction: 'back' });
  });

  it('back khi lịch sử chỉ có 1 mục thì không làm gì', () => {
    expect(resolveNav({ target: 'back' }, ['S01'], frames)).toEqual({ kind: 'none' });
    expect(resolveNav({ target: 'back' }, [], frames)).toEqual({ kind: 'none' });
  });

  it('missing: đích không có trong project', () => {
    expect(resolveNav({ target: 'S12' }, ['S01'], frames)).toEqual({ kind: 'missing', target: 'S12' });
  });

  it('nhận cả Set làm danh sách frame', () => {
    expect(resolveNav({ target: 'S03' }, ['S01'], new Set(frames))).toMatchObject({ kind: 'go', target: 'S03' });
  });
});

describe('historyReducer (AC10)', () => {
  it('push thêm một mục', () => {
    expect(historyReducer(['S01'], { type: 'push', target: 'S02' })).toEqual(['S01', 'S02']);
  });

  it('back bỏ mục cuối', () => {
    expect(historyReducer(['S01', 'S02', 'S03'], { type: 'back' })).toEqual(['S01', 'S02']);
  });

  it('back khi chỉ còn 1 mục thì không đổi', () => {
    const history = ['S01'];
    expect(historyReducer(history, { type: 'back' })).toBe(history);
  });

  it('reset về màn bắt đầu', () => {
    expect(historyReducer(['S01', 'S02', 'S03'], { type: 'reset', start: 'S01' })).toEqual(['S01']);
    expect(historyReducer(['S02', 'S03'], { type: 'reset', start: 'S01' })).toEqual(['S01']);
  });

  it('reset khi đã ở màn đầu với 1 mục thì không đổi', () => {
    const history = ['S01'];
    expect(historyReducer(history, { type: 'reset', start: 'S01' })).toBe(history);
  });
});

describe('fitScale (AC6)', () => {
  it('1440×900 với android-medium (412×915) cho 0,83 (764 / 915 = 0,835)', () => {
    expect(fitScale({ width: 1440, height: 900 }, 'android-medium')).toBe(0.83);
  });

  it('cửa sổ đủ lớn thì 1', () => {
    expect(fitScale({ width: 1440, height: 1051 }, 'android-medium')).toBe(1);
    expect(fitScale({ width: 1920, height: 1200 }, 'android-medium')).toBe(1);
  });

  it('thiếu 1 px chiều cao thì không còn là 1 (914 / 915 → 0,99)', () => {
    expect(fitScale({ width: 1440, height: 1050 }, 'android-medium')).toBe(0.99);
  });

  it('làm tròn xuống phần trăm nguyên, không vượt tỉ lệ vừa', () => {
    // thân cao 764 / 852 = 0,8967
    expect(fitScale({ width: 1440, height: 900 }, 'ios-standard')).toBe(0.89);
  });

  it('chiều rộng hẹp cũng giới hạn tỉ lệ', () => {
    // 200 / 400 = 0,5 dù chiều cao dư
    expect(fitScale({ width: 206, height: 5000 }, 'android-medium')).toBe(0.5);
  });

  it('sàn 0,25', () => {
    expect(fitScale({ width: 300, height: 200 }, 'android-medium')).toBe(0.25);
    expect(fitScale({ width: 0, height: 0 }, 'ios-se')).toBe(0.25);
  });

  it('dùng kích thước theo thiết bị', () => {
    // 764 / 667 = 1,15 → vừa
    expect(fitScale({ width: 1440, height: 900 }, 'ios-se')).toBe(1);
  });
});

describe('prototypeKeyAction (AC10, AC13)', () => {
  const key = (init: Partial<{ key: string; code: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }>) => ({ key: '', code: '', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...init });

  it('Esc thoát, ← lùi, R về màn đầu', () => {
    expect(prototypeKeyAction(key({ key: 'Escape', code: 'Escape' }))).toBe('close');
    expect(prototypeKeyAction(key({ key: 'ArrowLeft', code: 'ArrowLeft' }))).toBe('back');
    expect(prototypeKeyAction(key({ key: 'r', code: 'KeyR' }))).toBe('reset');
  });

  it('kèm phím bổ trợ thì ← và R không tính', () => {
    expect(prototypeKeyAction(key({ key: 'ArrowLeft', code: 'ArrowLeft', altKey: true }))).toBeNull();
    expect(prototypeKeyAction(key({ key: 'r', code: 'KeyR', metaKey: true }))).toBeNull();
    expect(prototypeKeyAction(key({ key: 'R', code: 'KeyR', shiftKey: true }))).toBeNull();
  });

  it('phím khác không làm gì', () => {
    expect(prototypeKeyAction(key({ key: 'p', code: 'KeyP' }))).toBeNull();
    expect(prototypeKeyAction(key({ key: 'ArrowRight', code: 'ArrowRight' }))).toBeNull();
  });
});
