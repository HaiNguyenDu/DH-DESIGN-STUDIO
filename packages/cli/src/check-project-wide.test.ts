import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ProjectFindingSchema } from '@studio/contract';
import type { RenderRequest } from '@studio/renderer';
import { REF, FakeRenderer, boot, cleanup, forbiddenRenderer, makeHome, stopAll, studio } from '../test/helpers.js';

const SCREENS = ['S01', 'S02', 'S03', 'S04', 'S05', 'S06', 'S07', 'S08', 'S09'];
/** Mọi màn dẫn tới mọi màn: không frame nào bị bỏ rơi. */
const linked = () => ({ navs: SCREENS });
const timer = (request: RenderRequest) => ({
  ...linked(),
  ...(['S07', 'S08', 'S09'].includes(request.frame) && {
    fixtures: [{ key: 'exam.timeLeft', text: request.frame === 'S07' ? '14:31' : '14:32', node: `${request.frame}.timer` }],
  }),
});

/** Cùng một kịch bản cho hai chế độ: server tắt (renderer giả cục bộ) và server bật (renderer cục bộ bị cấm, mọi việc qua REST). */
describe.each(['local', 'server'] as const)('AC22: studio check --project-wide, chế độ %s', (mode) => {
  let home: string;
  let fake: FakeRenderer;

  beforeEach(async () => {
    ({ home } = await makeHome());
    fake = new FakeRenderer({ concurrency: 3 });
  });
  afterEach(async () => {
    await stopAll();
    await cleanup(home);
  });

  /** Số đo đặt trước khi server khởi động: server vẽ sẵn mọi frame lúc khởi động và giữ số đo theo phiên bản. */
  const setup = async (facts: FakeRenderer['facts']) => {
    fake.facts = facts;
    if (mode === 'server') await (await boot(home, { core: { renderer: fake, debounceMs: 40 } })).core.idle();
  };
  const check = (...argv: string[]) => studio(home, ['check', REF, '--project-wide', ...argv], mode === 'server' ? forbiddenRenderer : () => fake);

  it('sạch: mã 0, cùng dạng { project, findings, counts }; chỉ đo frame màn hình ở theme đầu', async () => {
    await setup(linked);
    const result = await check('--json');
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.out).toEqual({ project: REF, findings: [], counts: { block: 0, should: 0, hint: 0 } });
    const measured = fake.calls.filter((call) => call.facts);
    expect(measured.length).toBeGreaterThan(0);
    expect(measured.every((call) => call.theme === 'light' && !call.frame.startsWith('DS-'))).toBe(true);
    if (mode === 'local') expect(fake.calls.map((call) => call.frame).sort()).toEqual(['S01', 'S02', 'S03', 'S04', 'S05', 'S05@dung', 'S05@sai', 'S06', 'S07', 'S07@het-gio', 'S08', 'S09']);
  });

  it('C-XF-01 làm mã thoát 2 (EXIT_BLOCKED), stderr nêu counts', async () => {
    await setup(timer);
    const result = await check('--json');
    expect(result.code).toBe(2);
    expect(result.out.findings).toEqual([
      {
        rule: 'C-XF-01',
        severity: 'block',
        frames: ['S07', 'S08', 'S09'],
        node: 'S07.timer',
        message: 'exam.timeLeft hiện "14:31" ở S07, khác "14:32" ở S08, S09',
        measured: { text: '14:31', frames: ['S07'] },
        expected: { text: '14:32', frames: ['S08', 'S09'] },
      },
    ]);
    for (const finding of result.out.findings) ProjectFindingSchema.parse(finding);
    expect(result.out.counts).toEqual({ block: 1, should: 0, hint: 0 });
    expect(result.err).toEqual({ error: { code: 'CHECK_BLOCKED', message: expect.stringContaining('1 lỗi Chặn xuyên màn'), counts: { block: 1, should: 0, hint: 0 } } });
  });

  it('chỉ Nên sửa (C-XF-03) thì mã 0; màn bắt đầu của flows.json không bị báo', async () => {
    await setup((request) => ({ navs: request.frame === 'S01' ? ['S02', 'S03', 'S04', 'S05', 'S07', 'S08'] : [] }));
    const result = await check('--json');
    expect(result.code).toBe(0);
    expect(result.out.findings.map((finding: { rule: string; frames: string[] }) => [finding.rule, finding.frames])).toEqual([['C-XF-03', ['S09']]]);
    expect(result.out.counts).toEqual({ block: 0, should: 1, hint: 0 });
  });

  it('--project-wide không đi cùng --frame hay --theme: mã 1', async () => {
    await setup(linked);
    expect((await check('--frame', 'S07')).code).toBe(1);
    expect((await check('--theme', 'dark')).code).toBe(1);
  });
});
