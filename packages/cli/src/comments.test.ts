import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CommentSchema } from '@studio/contract';
import { REF, WS, cleanup, forbiddenRenderer, makeHome, studio } from '../test/helpers.js';

/** comments và reply không dùng renderer: `forbiddenRenderer` làm test hỏng nếu lệnh mở renderer. */
let home: string;
let dir: string;
beforeEach(async () => {
  ({ home, projectDir: dir } = await makeHome());
});
afterEach(() => cleanup(home));

const FIXED = '01JB4A7Q3V8N2M5K6R9T0XYZ4B'; // S07, đã fixed
const OPEN = '01JB4B2X5W9P3N6M7Q8R1STV0E'; // S05@sai, đang mở
const cli = (...argv: string[]) => studio(home, argv, forbiddenRenderer);
const saved = async (id: string) => CommentSchema.parse(JSON.parse(await readFile(join(dir, 'comments', `${id}.json`), 'utf8')));

describe('AC25: studio comments, server tắt', () => {
  it('liệt kê mọi góp ý theo id: mã 0, JSON ở stdout', async () => {
    const result = await cli('comments', REF, '--json');
    expect(result.code, result.stderr).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.out.project).toBe(REF);
    expect(result.out.comments.map((comment: { id: string }) => comment.id)).toEqual([FIXED, OPEN]);
    for (const comment of result.out.comments) CommentSchema.parse(comment);
  });

  it('--status và --frame lọc được, kết hợp được; không khớp thì danh sách rỗng, mã 0', async () => {
    const ids = async (...argv: string[]) => (await cli('comments', REF, ...argv)).out.comments.map((comment: { id: string }) => comment.id);
    expect(await ids('--status', 'open')).toEqual([OPEN]);
    expect(await ids('--status', 'fixed')).toEqual([FIXED]);
    expect(await ids('--status', 'wontfix')).toEqual([]);
    expect(await ids('--status', 'closed')).toEqual([]);
    expect(await ids('--frame', 'S07')).toEqual([FIXED]);
    expect(await ids('--frame', 'S05@sai')).toEqual([OPEN]);
    expect(await ids('--frame', 'S07', '--status', 'open')).toEqual([]);
    expect((await cli('comments', REF, '--frame', 'S01')).code).toBe(0);
  });

  it('mã 1: trạng thái ngoài open|fixed|wontfix|closed, thiếu tham chiếu, tham chiếu sai dạng', async () => {
    for (const argv of [['comments', REF, '--status', 'done'], ['comments'], ['comments', 'chi-workspace'], ['comments', REF, '--frame']]) {
      const result = await cli(...argv);
      expect(result.code, argv.join(' ')).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.err.error.code).toBe('USAGE');
    }
  });

  it('mã 3: workspace, project hoặc frame không có', async () => {
    const cases: [string[], string][] = [
      [['comments', 'khong-co/hoc-lai-o-to'], 'WORKSPACE_NOT_FOUND'],
      [['comments', `${WS}/khong-co`], 'PROJECT_NOT_FOUND'],
      [['comments', REF, '--frame', 'S99'], 'FRAME_NOT_FOUND'],
    ];
    for (const [argv, code] of cases) {
      const result = await cli(...argv);
      expect(result.code, code).toBe(3);
      expect(result.err.error.code).toBe(code);
    }
  });

  it('mã 4: project.json không hợp lệ', async () => {
    await writeFile(join(dir, 'project.json'), '{"schemaVersion":1}');
    const result = await cli('comments', REF);
    expect(result.code).toBe(4);
    expect(result.err.error.code).toBe('INVALID_DATA');
  });
});

describe('AC25: studio reply, server tắt', () => {
  it('chỉ thêm message: mã 0, actor agent, trạng thái giữ nguyên', async () => {
    const result = await cli('reply', REF, OPEN, 'Đã xem, sẽ sửa', '--json');
    expect(result.code, result.stderr).toBe(0);
    expect(result.out.project).toBe(REF);
    const comment = await saved(OPEN);
    expect(result.out.comment).toEqual(comment);
    expect(comment.status).toBe('open');
    expect(comment.resolution).toBeUndefined();
    expect(comment.messages.at(-1)).toMatchObject({ author: { kind: 'agent', name: 'agent' }, body: 'Đã xem, sẽ sửa' });
  });

  it('tên agent lấy từ STUDIO_AGENT_NAME; chỉ có khoảng trắng thì dùng "agent"', async () => {
    await studio(home, ['reply', REF, OPEN, 'Một'], forbiddenRenderer, { env: { STUDIO_AGENT_NAME: 'designer-theory' } });
    await studio(home, ['reply', REF, OPEN, 'Hai'], forbiddenRenderer, { env: { STUDIO_AGENT_NAME: '  ' } });
    const messages = (await saved(OPEN)).messages.slice(-2);
    expect(messages.map((message) => message.author)).toEqual([
      { kind: 'agent', name: 'designer-theory' },
      { kind: 'agent', name: 'agent' },
    ]);
  });

  it('--fixed: thêm message rồi đổi sang fixed qua applyStatusChange, resolution do agent, đúng phiên bản frame', async () => {
    const result = await studio(home, ['reply', REF, OPEN, 'Đã sửa', '--fixed'], forbiddenRenderer, { env: { STUDIO_AGENT_NAME: 'coder' } });
    expect(result.code, result.stderr).toBe(0);
    const comment = await saved(OPEN);
    expect(comment.status).toBe('fixed');
    expect(comment.messages.map((message) => message.body)).toEqual([expect.any(String), 'Đã sửa']);
    expect(comment.resolution).toMatchObject({ status: 'fixed', by: { kind: 'agent', name: 'coder' }, frameVersion: expect.stringMatching(/^[0-9a-f]{12}$/) });
  });

  it('--wontfix "lý do": lý do thành một message, trạng thái wontfix', async () => {
    const result = await cli('reply', REF, OPEN, 'Không đổi', '--wontfix', 'Theo yêu cầu của PM');
    expect(result.code, result.stderr).toBe(0);
    const comment = await saved(OPEN);
    expect(comment.status).toBe('wontfix');
    expect(comment.messages.slice(-2).map((message) => message.body)).toEqual(['Không đổi', 'Theo yêu cầu của PM']);
    expect(comment.resolution?.status).toBe('wontfix');
  });

  it('mã 1: --wontfix thiếu giá trị; --fixed cùng --wontfix; thiếu đối số; không có tuỳ chọn --closed', async () => {
    const before = await saved(OPEN);
    const cases = [
      ['reply', REF, OPEN, 'Không đổi', '--wontfix'],
      ['reply', REF, OPEN, 'x', '--fixed', '--wontfix', 'lý do'],
      ['reply', REF, OPEN, 'x', '--wontfix', 'lý do', '--fixed'],
      ['reply', REF, OPEN],
      ['reply', REF],
      ['reply', REF, OPEN, 'x', '--closed'],
      ['reply', REF, OPEN, 'x', '--status', 'closed'],
    ];
    for (const argv of cases) {
      const result = await cli(...argv);
      expect(result.code, argv.join(' ')).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.err.error.code).toBe('USAGE');
    }
    expect(await saved(OPEN)).toEqual(before);
  });

  it('mã 4 REASON_REQUIRED: lý do rỗng hoặc chỉ khoảng trắng; không ghi message nào', async () => {
    const before = await saved(OPEN);
    for (const reason of ['', '   ', '\t\n']) {
      const result = await cli('reply', REF, OPEN, 'Không đổi', '--wontfix', reason);
      expect(result.code, JSON.stringify(reason)).toBe(4);
      expect(result.stdout).toBe('');
      expect(result.err.error.code).toBe('REASON_REQUIRED');
    }
    expect(await saved(OPEN)).toEqual(before);
  });

  it('mã 4: nội dung trả lời rỗng hoặc chỉ khoảng trắng', async () => {
    for (const body of ['', '  ']) {
      const result = await cli('reply', REF, OPEN, body);
      expect(result.code).toBe(4);
      expect(result.err.error.code).toBe('INVALID_DATA');
    }
  });

  it('không lệnh nào đặt được closed: reply thường, --fixed, --wontfix không bao giờ ra closed', async () => {
    await cli('reply', REF, OPEN, 'a');
    await cli('reply', REF, OPEN, 'b', '--fixed');
    await cli('reply', REF, OPEN, 'c', '--wontfix', 'lý do');
    expect((await saved(OPEN)).status).not.toBe('closed');
    expect((await cli('comments', REF, '--status', 'closed')).out.comments).toEqual([]);
  });

  it('mã 3: id không tồn tại, id sai dạng (không đọc ngoài comments/), workspace, project', async () => {
    const cases: [string[], string][] = [
      [['reply', REF, '01ARZ3NDEKTSV4RRFFQ69G5FAV', 'x'], 'COMMENT_NOT_FOUND'],
      [['reply', REF, '../project', 'x'], 'COMMENT_NOT_FOUND'],
      [['reply', 'khong-co/hoc-lai-o-to', OPEN, 'x'], 'WORKSPACE_NOT_FOUND'],
      [['reply', `${WS}/khong-co`, OPEN, 'x'], 'PROJECT_NOT_FOUND'],
    ];
    for (const [argv, code] of cases) {
      const result = await cli(...argv);
      expect(result.code, code).toBe(3);
      expect(result.stdout).toBe('');
      expect(result.err.error.code).toBe(code);
    }
  });

  it('mã 4: project.json không hợp lệ', async () => {
    await writeFile(join(dir, 'project.json'), '{"schemaVersion":1}');
    const result = await cli('reply', REF, OPEN, 'x');
    expect(result.code).toBe(4);
    expect(result.err.error.code).toBe('INVALID_DATA');
  });
});
