import { cp, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FrameNodesSchema } from '@studio/contract';
import { createWorkspace, nodesPath, projectDir, snapshotPath, StudioCore } from './index.js';

const SAMPLE = resolve(import.meta.dirname, '../../../fixtures/sample-project');

const pngSize = (bytes: Buffer) => ({ width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) });
/** Kích thước WebP lossy ("VP8 "): hai số 14 bit nằm sau mã khung 3 byte. */
const webpSize = (bytes: Buffer) => {
  expect(bytes.toString('latin1', 0, 4)).toBe('RIFF');
  expect(bytes.toString('latin1', 8, 16)).toBe('WEBPVP8 ');
  return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
};

describe('AC3, AC20: core ghi ảnh các mức và bản đồ node', () => {
  let home: string;
  let dir: string;
  let core: StudioCore;
  let version: string;
  const snapshots: { levels: string[] }[] = [];

  beforeAll(async () => {
    home = await mkdtemp(join(tmpdir(), 'studio-render-files-'));
    await createWorkspace({ home, name: 'Starnest', slug: 'starnest' });
    dir = projectDir(home, 'starnest', 'hoc-lai-o-to');
    await cp(SAMPLE, dir, { recursive: true });
    // Chỉ giữ S07 cho nhanh: test này kiểm file ghi ra, không kiểm cả project.
    for (const name of await readdir(join(dir, 'screens'))) if (name !== 'S07') await rm(join(dir, 'screens', name), { recursive: true });
    core = new StudioCore({ home });
    core.on((event) => {
      if (event.event === 'frame.snapshot') snapshots.push(event.data);
    });
    await core.start();
    await core.idle();
    version = core.getCanvas('starnest', 'hoc-lai-o-to').pages.flatMap((page) => page.frames).find((frame) => frame.id === 'S07')?.version as string;
  }, 60_000);

  afterAll(async () => {
    await core.stop();
    await rm(home, { recursive: true, force: true });
  });

  it('mỗi theme có đủ 2x png, 1x và 0.25x webp đúng kích thước (android-medium 412 × 915)', async () => {
    expect(version).toMatch(/^[0-9a-f]{12}$/);
    for (const theme of ['light', 'dark']) {
      const read = (level: string) => readFile(snapshotPath(dir, 'S07', version, theme, level));
      expect(pngSize(await read('2x'))).toEqual({ width: 824, height: 1830 });
      expect(webpSize(await read('1x'))).toEqual({ width: 412, height: 915 });
      expect(webpSize(await read('0.25x'))).toEqual({ width: 103, height: 229 });
    }
  });

  it('nodes.json của từng theme có rect của S07.optionA', async () => {
    for (const theme of ['light', 'dark']) {
      const nodes = FrameNodesSchema.parse(JSON.parse(await readFile(nodesPath(dir, 'S07', version, theme), 'utf8')));
      expect(nodes).toMatchObject({ frame: 'S07', version, theme });
      const option = nodes.nodes['S07.optionA'];
      expect(option?.rect.width).toBeGreaterThan(0);
      expect(option?.rect.height).toBeGreaterThan(0);
    }
  });

  it('frame.snapshot báo đủ ba mức và getSnapshotFile trả file của từng mức', async () => {
    expect(snapshots.length).toBeGreaterThan(0);
    for (const data of snapshots) expect(data.levels).toEqual(['2x', '1x', '0.25x']);
    for (const level of ['2x', '1x', '0.25x']) {
      expect(await core.getSnapshotFile('starnest', 'hoc-lai-o-to', 'S07', version, level, 'light')).toBe(snapshotPath(dir, 'S07', version, 'light', level));
    }
  });
});
