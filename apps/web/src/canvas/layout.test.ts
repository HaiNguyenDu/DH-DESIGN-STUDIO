import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { GROUP_GAP, SECTION_GAP, SECTION_LABEL_GAP, STATE_GAP, frameLabelMode, layoutCanvas, type LayoutFrameInput, type LayoutInput } from './layout.js';

const SAMPLE = resolve(import.meta.dirname, '../../../../fixtures/sample-project');
const DEVICE_SIZE = { 'android-medium': { width: 412, height: 915 } } as const;

const readJson = (path: string) => JSON.parse(readFileSync(join(SAMPLE, path), 'utf8')) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Đầu vào bố cục dựng từ project.json và screens/*\/screen.json của sample-project. */
function sampleInput(): LayoutInput {
  const project = readJson('project.json');
  const frames: LayoutFrameInput[] = [];
  for (const dir of readdirSync(join(SAMPLE, 'screens')).sort()) {
    const screen = readJson(`screens/${dir}/screen.json`);
    const size = DEVICE_SIZE[screen.device as keyof typeof DEVICE_SIZE];
    const base = { screen: screen.code, section: screen.section, order: screen.order, ...size };
    frames.push({ ...base, id: screen.code, kind: 'screen' });
    for (const state of screen.states) frames.push({ ...base, id: `${screen.code}@${state.id}`, kind: 'state' });
  }
  return { sections: project.sections, frames };
}

describe('AC28: bố cục sample-project', () => {
  const layout = layoutCanvas(sampleInput());
  const frame = (id: string) => layout.frames.find((placed) => placed.id === id)!;

  it('dữ liệu đúng như kỳ vọng: 12 frame, 3 section', () => {
    expect(sampleInput().frames).toHaveLength(12);
    expect(layout.frames).toHaveLength(12);
  });

  it('mỗi section một hàng theo đúng thứ tự trong project.json, mọi frame cùng y trong hàng', () => {
    expect(layout.sections.map((section) => section.id)).toEqual(readJson('project.json').sections.map((section: { id: string }) => section.id));
    for (const section of layout.sections) {
      const rows = new Set(layout.frames.filter((placed) => placed.section === section.id).map((placed) => placed.y));
      expect([...rows]).toEqual([section.rowY]);
    }
    const rowYs = layout.sections.map((section) => section.rowY);
    expect([...rowYs].sort((a, b) => a - b)).toEqual(rowYs);
  });

  it('giữa các section cách 240 (từ đáy hàng trên tới nhãn section dưới)', () => {
    expect(SECTION_GAP).toBe(240);
    const [onboarding, theory, practical] = layout.sections;
    expect(onboarding!.y).toBe(0);
    expect(theory!.y - (onboarding!.rowY + 915)).toBe(240);
    expect(practical!.y - (theory!.rowY + 915)).toBe(240);
  });

  it('nhãn section cách hàng frame 40', () => {
    expect(SECTION_LABEL_GAP).toBe(40);
    for (const section of layout.sections) expect(section.rowY - section.y).toBe(40);
  });

  it('frame trạng thái nằm ngay bên phải màn gốc, cách 40, cùng hàng', () => {
    expect(STATE_GAP).toBe(40);
    const s05 = frame('S05');
    const dung = frame('S05@dung');
    const sai = frame('S05@sai');
    expect(dung.x - (s05.x + s05.width)).toBe(40);
    expect(sai.x - (dung.x + dung.width)).toBe(40);
    expect(dung.y).toBe(s05.y);
    const hetGio = frame('S07@het-gio');
    expect(hetGio.x - (frame('S07').x + frame('S07').width)).toBe(40);
  });

  it('các nhóm màn gốc cách nhau 120 (tính từ frame cuối của nhóm trước)', () => {
    expect(GROUP_GAP).toBe(120);
    expect(frame('S02').x - (frame('S01').x + frame('S01').width)).toBe(120);
    expect(frame('S04').x - (frame('S03').x + frame('S03').width)).toBe(120);
    expect(frame('S06').x - (frame('S05@sai').x + frame('S05@sai').width)).toBe(120);
    expect(frame('S08').x - (frame('S07@het-gio').x + frame('S07@het-gio').width)).toBe(120);
  });

  it('toạ độ tuyệt đối khớp tính tay (màn 412 × 915)', () => {
    const at = (id: string) => [frame(id).x, frame(id).y];
    expect(at('S01')).toEqual([0, 40]);
    expect(at('S02')).toEqual([532, 40]);
    expect(at('S03')).toEqual([0, 1235]);
    expect(at('S05')).toEqual([1064, 1235]);
    expect(at('S05@dung')).toEqual([1516, 1235]);
    expect(at('S05@sai')).toEqual([1968, 1235]);
    expect(at('S06')).toEqual([2500, 1235]);
    expect(at('S07@het-gio')).toEqual([3484, 1235]);
    expect(at('S08')).toEqual([4016, 1235]);
    expect(at('S09')).toEqual([0, 2430]);
    expect(layout.sections.map((section) => [section.id, section.x, section.y, section.width, section.height])).toEqual([
      ['onboarding', 0, 0, 944, 955],
      ['theory', 0, 1195, 4428, 955],
      ['practical', 0, 2390, 412, 955],
    ]);
    expect(layout.bounds).toEqual({ x: 0, y: 0, width: 4428, height: 3345 });
  });

  it('thứ tự đọc: theo section, màn gốc rồi các trạng thái của nó', () => {
    expect(layout.readingOrder).toEqual(['S01', 'S02', 'S03', 'S04', 'S05', 'S05@dung', 'S05@sai', 'S06', 'S07', 'S07@het-gio', 'S08', 'S09']);
  });

  it('không có hai frame chồng nhau', () => {
    for (const a of layout.frames) {
      for (const b of layout.frames) {
        if (a === b) continue;
        const overlap = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
        expect(overlap, `${a.id} chồng ${b.id}`).toBe(false);
      }
    }
  });
});

describe('AC28: layoutCanvas với dữ liệu khác', () => {
  const box = { width: 100, height: 200 };

  it('theo order của màn, không theo thứ tự đầu vào; frame lẫn lộn vẫn ra đúng nhóm', () => {
    const layout = layoutCanvas({
      sections: [{ id: 'a', name: 'A' }],
      frames: [
        { id: 'S02', kind: 'screen', screen: 'S02', section: 'a', order: 20, ...box },
        { id: 'S01@x', kind: 'state', screen: 'S01', section: 'a', order: 10, ...box },
        { id: 'S01', kind: 'screen', screen: 'S01', section: 'a', order: 10, ...box },
      ],
    });
    expect(layout.readingOrder).toEqual(['S01', 'S01@x', 'S02']);
  });

  it('cao khác nhau: section kế tiếp cách 240 tính từ frame cao nhất của hàng', () => {
    const layout = layoutCanvas({
      sections: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
      frames: [
        { id: 'S01', kind: 'screen', screen: 'S01', section: 'a', order: 10, width: 100, height: 300 },
        { id: 'S02', kind: 'screen', screen: 'S02', section: 'a', order: 20, width: 100, height: 500 },
        { id: 'S03', kind: 'screen', screen: 'S03', section: 'b', order: 30, ...box },
      ],
    });
    expect(layout.sections[1]!.y).toBe(40 + 500 + 240);
  });

  it('section rỗng bị bỏ qua, không để hở 240', () => {
    const layout = layoutCanvas({
      sections: [{ id: 'trong', name: 'Trống' }, { id: 'b', name: 'B' }],
      frames: [{ id: 'S01', kind: 'screen', screen: 'S01', section: 'b', order: 10, ...box }],
    });
    expect(layout.sections.map((section) => section.id)).toEqual(['b']);
    expect(layout.sections[0]!.y).toBe(0);
  });

  it('project không có frame: bố cục rỗng, bounds 0', () => {
    expect(layoutCanvas({ sections: [], frames: [] })).toEqual({ sections: [], frames: [], readingOrder: [], bounds: { x: 0, y: 0, width: 0, height: 0 } });
  });

  it('không sửa đầu vào', () => {
    const input = sampleInput();
    const copy = structuredClone(input);
    layoutCanvas(input);
    expect(input).toEqual(copy);
  });
});

describe('AC28: frameLabelMode', () => {
  it.each([
    [8, 'full'],
    [1, 'full'],
    [0.15, 'full'],
    [0.1499, 'code-only'],
    [0.1, 'code-only'],
    [0.06, 'code-only'],
    [0.0599, 'hidden'],
    [0.02, 'hidden'],
  ] as const)('zoom %d → %s', (zoom, mode) => {
    expect(frameLabelMode(zoom)).toBe(mode);
  });
});
