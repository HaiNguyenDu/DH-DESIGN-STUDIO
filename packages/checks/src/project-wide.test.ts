import { mkdtemp, rm } from 'node:fs/promises';
import { readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FrameFactsSchema, ProjectFindingSchema, type FrameFacts } from '@studio/contract';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { runProjectWideChecks } from './index.js';
import { projectRules, rules } from './registry.js';
import { closeSampleBrowser, FIXTURES_DIR, renderProjectSample } from './testing/render-sample.js';
import type { ProjectRule } from './types.js';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 30_000 });
afterAll(closeSampleBrowser);

type Level = 'block' | 'should' | 'hint';
const LEVEL_OF: Record<string, Level> = { Chặn: 'block', 'Nên sửa': 'should', 'Gợi ý': 'hint' };

/** Bảng luật ở docs/05 mục 1.8. */
function docsTable(): Record<string, Level> {
  const doc = readFileSync(new URL('../../../docs/05-quality-gates.md', import.meta.url), 'utf8');
  const section = doc.slice(doc.indexOf('### 1.8'), doc.indexOf('### 1.9'));
  const table: Record<string, Level> = {};
  for (const [, id, level] of section.matchAll(/^\|\s*(C-[A-Z0-9]+-\d{2})\s*\|\s*([^|]+?)\s*\|/gm)) table[id as string] = LEVEL_OF[level as string] as Level;
  return table;
}

const sample = (rule: string, kind: string) => join(FIXTURES_DIR, rule, kind);
const dirs = (path: string) => readdirSync(path, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);

describe('projectRules', () => {
  it('đúng bốn luật C-XF-01 đến C-XF-04 với mức của docs/05 mục 1.8, tách khỏi luật một frame', () => {
    expect(Object.fromEntries(projectRules.map((rule) => [rule.id, rule.severity]))).toEqual(docsTable());
    expect(projectRules.map((rule) => rule.id)).toEqual(['C-XF-01', 'C-XF-02', 'C-XF-03', 'C-XF-04']);
    expect(rules.some((rule) => rule.id.startsWith('C-XF-'))).toBe(false);
  });
});

describe.each(projectRules.map((rule) => rule.id))('%s', (id) => {
  const samples = dirs(join(FIXTURES_DIR, id));

  it('có ít nhất một mẫu đạt và một mẫu không đạt', () => {
    expect(samples.some((name) => name.startsWith('pass'))).toBe(true);
    expect(samples.some((name) => name.startsWith('fail'))).toBe(true);
  });

  it.each(samples.filter((name) => name.startsWith('pass')))('mẫu %s: không có finding của luật', async (name) => {
    const { findings } = await renderProjectSample(sample(id, name), 'android-medium');
    expect(findings.filter((finding) => finding.rule === id)).toEqual([]);
  });

  it.each(samples.filter((name) => name.startsWith('fail')))('mẫu %s: có finding hợp lệ của luật', async (name) => {
    const { findings, facts } = await renderProjectSample(sample(id, name), 'android-medium');
    for (const entry of facts) FrameFactsSchema.parse(entry);
    const found = findings.filter((finding) => finding.rule === id);
    expect(found.length).toBeGreaterThanOrEqual(1);
    for (const finding of found) {
      ProjectFindingSchema.parse(finding);
      expect(finding.severity).toBe(projectRules.find((rule) => rule.id === id)?.severity);
      expect(finding.node).toBeDefined();
      expect(finding.measured).toBeDefined();
      expect(finding.expected).toBeDefined();
    }
  });
});

describe('nội dung finding trên mẫu', () => {
  it('C-XF-01: nêu giá trị lệch, frame lệch trước, rồi frame chuẩn', async () => {
    const { findings, counts } = await renderProjectSample(sample('C-XF-01', 'fail'), 'android-medium');
    expect(findings).toEqual([
      {
        rule: 'C-XF-01',
        severity: 'block',
        frames: ['S02', 'S01'],
        node: 'S02.done',
        message: 'progress.theoryDone hiện "421" ở S02, khác "412" ở S01',
        measured: { text: '421', frames: ['S02'] },
        expected: { text: '412', frames: ['S01'] },
      },
    ]);
    expect(counts).toEqual({ block: 1, should: 0, hint: 0 });
  });

  it('C-XF-02: bo góc nút chính lệch ở S02', async () => {
    const { findings } = await renderProjectSample(sample('C-XF-02', 'fail'), 'android-medium');
    const found = findings.filter((finding) => finding.rule === 'C-XF-02');
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ frames: ['S02', 'S01'], node: 'S02.next', measured: { 'bo góc': '2px', frames: ['S02'] } });
    expect(found[0]?.message).toMatch(/^Button\/Primary: bo góc 2px ở S02, khác \d+px ở S01$/);
  });

  it('C-XF-03: màn không ai dẫn tới bị báo; màn bắt đầu của flows và frame @state thì không', async () => {
    const fail = await renderProjectSample(sample('C-XF-03', 'fail'), 'android-medium');
    expect(fail.findings.filter((finding) => finding.rule === 'C-XF-03').map((finding) => [finding.frames, finding.message])).toEqual([[['S03'], 'S03 không có màn nào dẫn tới']]);
    const pass = await renderProjectSample(sample('C-XF-03', 'pass'), 'android-medium');
    expect(pass.facts.map((entry) => entry.frame)).toEqual(['S01', 'S02', 'S03', 'S03@trong']);
  });

  it('C-XF-04: báo một lần cho khối ngoài cùng, không báo lại khối con', async () => {
    const { findings } = await renderProjectSample(sample('C-XF-04', 'fail'), 'android-medium');
    const found = findings.filter((finding) => finding.rule === 'C-XF-04');
    expect(found).toEqual([
      expect.objectContaining({
        frames: ['S01', 'S02', 'S03'],
        node: 'S01.hero',
        message: 'Bố cục minh hoạ lặp ở 3 màn (S01, S02, S03): Illustration/Hero(Shape/Circle,Shape/Circle)',
      }),
    ]);
  });
});

/** Số đo dựng tay cho các ca biên của luật thuần. */
const facts = (frame: string, patch: Partial<FrameFacts> = {}): FrameFacts => ({
  schemaVersion: 1,
  frame,
  version: '000000000000',
  theme: 'light',
  fixtures: [],
  roles: [],
  navs: [],
  blocks: [],
  ...patch,
});
const role = (height: number, patch: Partial<FrameFacts['roles'][number]> = {}): FrameFacts['roles'][number] => ({
  role: 'Button/Primary',
  height,
  radius: [12, 12, 12, 12],
  color: 'rgb(255, 255, 255)',
  background: 'rgb(0, 0, 0)',
  border: null,
  stateful: false,
  ...patch,
});
const ruleOf = (id: string) => projectRules.find((rule) => rule.id === id) as ProjectRule;

describe('luật thuần', () => {
  it('C-XF-02: lệch đúng 1 px vẫn đạt, quá 1 px thì báo; chiều cao chỉ so ở control', () => {
    const run = (other: FrameFacts['roles'][number]) => ruleOf('C-XF-02').run({ frames: ['S01', 'S02'], facts: [facts('S01', { roles: [role(56)] }), facts('S02', { roles: [other] })], flows: undefined });
    expect(run(role(57, { radius: [13, 11, 12, 12] }))).toEqual([]);
    expect(run(role(57.5)).map((finding) => finding.message)).toEqual(['Button/Primary: chiều cao 57.5px ở S02, khác 56px ở S01']);
    expect(run(role(80, { role: 'Card/Lesson' }))).toEqual([]);
  });

  it('C-XF-03: không có flows.json thì frame đầu là màn bắt đầu; data-nav="back" và tự dẫn tới mình không tính', () => {
    const run = ruleOf('C-XF-03').run({
      frames: ['S01', 'S02', 'S02@loi', 'S03'],
      facts: [facts('S01', { navs: ['back'] }), facts('S02', { navs: ['S02'] }), facts('S02@loi', { navs: ['S02', 'S03'] })],
      flows: undefined,
    });
    expect(run.map((finding) => finding.frames)).toEqual([['S02']]);
  });

  it('C-XF-04: khối bấm được hoặc chỉ có một role con không phải minh hoạ; frame @state cùng màn chỉ tính một màn', () => {
    const block = (tree: string, size: number, interactive = false) => ({ tree, size, interactive, parent: null });
    const run = (list: FrameFacts['blocks'], frames: string[]) => ruleOf('C-XF-04').run({ frames, facts: frames.map((frame) => facts(frame, { blocks: list })), flows: undefined });
    expect(run([block('Card(Chip,Chip)', 3, true), block('Hero(Shape)', 2)], ['S01', 'S02', 'S03'])).toEqual([]);
    expect(run([block('Hero(Shape,Shape)', 3)], ['S01', 'S01@a', 'S02'])).toEqual([]);
  });
});

describe('runProjectWideChecks', () => {
  it('bỏ qua frame Design System, đọc flows.json, luật lỗi báo kèm mã luật', async () => {
    const projectDir = await mkdtemp(join(tmpdir(), 'studio-xf-'));
    try {
      const seen: string[][] = [];
      const capture: ProjectRule = {
        id: 'C-XF-09',
        severity: 'hint',
        run: (ctx) => {
          seen.push([...ctx.frames, ...ctx.facts.map((entry) => entry.frame), String(ctx.flows)]);
          return [];
        },
      };
      const result = await runProjectWideChecks({ projectDir, frames: ['S01', 'DS-colors'], facts: [facts('S01'), facts('DS-colors')] }, [capture]);
      expect(result).toEqual({ findings: [], counts: { block: 0, should: 0, hint: 0 } });
      expect(seen).toEqual([['S01', 'S01', 'undefined']]);
      const broken: ProjectRule = { id: 'C-XF-09', severity: 'block', run: () => { throw new Error('hỏng'); } };
      await expect(runProjectWideChecks({ projectDir, frames: [], facts: [] }, [broken])).rejects.toThrow('Luật C-XF-09 lỗi: hỏng');
    } finally {
      await rm(projectDir, { recursive: true, force: true });
    }
  });
});
