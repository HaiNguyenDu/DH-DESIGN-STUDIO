import { readFileSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ServerEvent } from '@studio/contract';
import { StudioCore, checksPath } from './index.js';
import { FakeRenderer, PROJECT, WS, makeProject, sleep, type Fixture } from './testing/fake-renderer.js';

const readJson = async (file: string) => JSON.parse(await readFile(file, 'utf8'));
const FRAMES = ['S01', 'S07', 'S07@het-gio'];

describe('AC9: khoá cache kết quả kiểm', () => {
  let fixture: Fixture;
  let core: StudioCore | undefined;
  let renderer: FakeRenderer;
  let events: ServerEvent[];

  const open = async (): Promise<void> => {
    renderer = new FakeRenderer();
    // Vi phạm C-COPY-08 do fixtures.json đang chứa chữ "SAI": chỉ có thể đổi khi renderer chạy lại.
    renderer.findings = (request) => {
      const text = readFileSyncSafe(join(request.projectDir, 'data/fixtures.json'));
      return text.includes('SAI') ? [{ rule: 'C-COPY-08', severity: 'block', node: 'S07.timer', message: 'Chữ không khớp fixtures.json' }] : [];
    };
    events = [];
    core = new StudioCore({ home: fixture.home, renderer, debounceMs: 40 });
    core.on((event) => events.push(event));
    await core.start();
    await core.idle();
    await sleep(250);
    await core.idle();
  };
  const close = async (): Promise<void> => {
    await core?.stop();
    core = undefined;
  };
  const settle = async (): Promise<void> => {
    await sleep(350);
    await core?.idle();
  };
  const edit = async (rel: string, change: (text: string) => string): Promise<void> => {
    const file = join(fixture.dir, rel);
    await writeFile(file, change(await readFile(file, 'utf8')));
  };
  const rendered = () => renderer.requests.length;
  const light = (frame: string) => core?.getFrameChecks(WS, PROJECT, frame, 'light');

  beforeEach(async () => {
    fixture = await makeProject();
    await open();
  }, 30_000);

  afterEach(async () => {
    await close();
    await rm(fixture.home, { recursive: true, force: true });
  });

  it('sửa một giá trị trong fixtures.json: kiểm lại mọi frame và kết quả đổi theo', async () => {
    expect((await light('S07'))?.checks?.findings).toEqual([]);
    const before = rendered();
    expect(before).toBe(FRAMES.length * 2);

    await edit('data/fixtures.json', (text) => text.replace('"14:32"', '"SAI"'));
    await settle();

    expect(rendered()).toBe(before + FRAMES.length * 2);
    const response = await light('S07');
    expect(response?.status).toBe('ready');
    expect(response?.checks?.findings.map((item) => item.rule)).toEqual(['C-COPY-08']);
    expect(response?.checks?.counts.block).toBe(1);
  });

  it.each(['data/glossary.json', 'assets/SOURCES.json'])('sửa %s: kiểm lại dù phiên bản frame không đổi', async (rel) => {
    const versions = (await core?.getProjectChecks(WS, PROJECT))?.frames;
    const before = rendered();
    await edit(rel, (text) => `${text.trimEnd()}\n\n`);
    await settle();
    expect(rendered()).toBe(before + FRAMES.length * 2);
    expect((await core?.getProjectChecks(WS, PROJECT))?.frames['S07']?.version).toBe(versions?.['S07']?.version);
  });

  it('thêm trạng thái vào screen.json (danh sách frame, states): kiểm lại cả các màn khác', async () => {
    const before = rendered();
    const rel = 'screens/S01/screen.json';
    const screen = await readJson(join(fixture.dir, rel));
    screen.states.push({ id: 'moi', name: 'Mới', file: 'moi.html' });
    await writeFile(join(fixture.dir, 'screens/S01/moi.html'), await readFile(join(fixture.dir, 'screens/S01/index.html'), 'utf8'));
    await writeFile(join(fixture.dir, rel), JSON.stringify(screen, null, 2));
    await settle();
    // S01@moi chưa từng kiểm (2 theme) và 3 frame cũ phải kiểm lại vì danh sách frame đổi.
    expect(rendered()).toBe(before + (FRAMES.length + 1) * 2);
    for (const frame of ['S07', 'S07@het-gio']) expect((await light(frame))?.status).toBe('ready');
  });

  it('khởi động lại: giữ kết quả khi không đổi gì, kiểm lại khi fixtures.json đổi lúc server tắt', async () => {
    await close();
    await open();
    expect(rendered()).toBe(0);

    await close();
    await edit('data/fixtures.json', (text) => text.replace('"14:32"', '"SAI"'));
    await open();
    expect(rendered()).toBe(FRAMES.length * 2);
    expect((await light('S07'))?.checks?.findings).toHaveLength(1);
  }, 30_000);

  it('file kết quả ghi khoá đầu vào; file thiếu khoá (bản cũ) bị coi là hết hiệu lực', async () => {
    const dir = fixture.dir;
    const version = (await light('S07'))?.version as string;
    const file = checksPath(dir, 'S07', version, 'light');
    const saved = await readJson(file);
    expect(typeof saved.inputs).toBe('string');

    await close();
    delete saved.inputs;
    await writeFile(file, JSON.stringify(saved));
    await open();
    expect(renderer.callsFor('S07').map((request) => request.theme)).toEqual(['light']);
  }, 30_000);

  it('thêm miễn trừ: số lần gọi renderer không tăng, waived tính lúc đọc', async () => {
    renderer.findings = () => [{ rule: 'C-TOK-04', severity: 'block', node: 'S07.timer', message: 'Cỡ chữ lạ' }];
    await edit('data/fixtures.json', (text) => text.replace('"14:32"', '"15:00"'));
    await settle();
    const before = rendered();
    const first = await light('S07');
    expect(first?.checks?.findings[0]?.waived).toBe(true); // S07 đã có miễn trừ C-TOK-04 / S07.timer trong sample
    expect(first?.checks?.counts.block).toBe(0);

    const second = await light('S07@het-gio');
    expect(second?.checks?.findings[0]?.waived).toBe(false);
    expect(second?.checks?.counts.block).toBe(1);

    await core?.addWaiver(WS, PROJECT, 'S07@het-gio', { rule: 'C-TOK-04', node: 'S07.timer', reason: 'Cùng đồng hồ' });
    await settle();
    expect(rendered()).toBe(before);
    expect((await light('S07@het-gio'))?.checks?.findings[0]?.waived).toBe(true);
    expect((await light('S07@het-gio'))?.checks?.counts.block).toBe(0);
  });

  it('sửa tay waivers và status trong screen.json cũng không render lại', async () => {
    const before = rendered();
    const rel = 'screens/S07/screen.json';
    const screen = await readJson(join(fixture.dir, rel));
    screen.status = 'in-review';
    screen.waivers.push({ rule: 'C-COPY-03', frame: 'S07', node: 'S07', reason: 'Một dấu chấm than có chủ đích', by: 'lead', at: '2026-10-30T10:00:00+07:00' });
    await writeFile(join(fixture.dir, rel), JSON.stringify(screen, null, 2));
    await settle();
    expect(rendered()).toBe(before);
  });

  it('sửa tên project (project.json) không kiểm lại', async () => {
    const before = rendered();
    await core?.patchProject(WS, PROJECT, { name: 'Tên khác' });
    await settle();
    expect(rendered()).toBe(before);
  });
});

const readFileSyncSafe = (file: string): string => {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return '';
  }
};
