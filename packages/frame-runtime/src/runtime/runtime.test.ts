import { readFile } from 'node:fs/promises';
import { chromium, type Browser, type Frame, type Page } from 'playwright';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const APP = 'https://app.test';
const FRAME = 'https://frame.test';
const PROTOCOL = 1;

const TOKENS_CSS = `
:root { --space-8: 8px; --radius-sm: 8px; --shadow-card: 0px 2px 8px 0px rgb(31 29 26 / 0.12); --type-body-font-size: 16px; --color-neutral-0: #FFFFFF; }
:root[data-theme="light"] { --color-accent: #C2410C; --color-bg: #FFFFFF; }
:root[data-theme="dark"] { --color-accent: #F58A4A; --color-bg: #141311; }
`;

const FRAME_HTML = `<!doctype html><html data-theme="light"><head><meta charset="utf-8"><link rel="stylesheet" href="/tokens.css"><style>
body { margin: 0; font: 16px/20px sans-serif; }
main { display: flow-root; width: 420px; height: 600px; }
.cta { display: block; margin: 16px; width: 200px; height: 48px; padding: 8px; border: 0; font-size: 16px; color: #ffffff; background: var(--color-accent); border-radius: var(--radius-sm); box-shadow: var(--shadow-card); }
.note { margin: 0 16px; height: 20px; color: #123456; }
</style></head><body>
<main data-node="S1" data-role="Frame">
  <button class="cta" data-node="S1.cta" data-role="Button" data-nav="S2" onclick="window.clicked = true">Tiếp tục</button>
  <p class="note" data-node="S1.note">  Ghi   chú
    cuối </p>
  <div><span data-node="S1.deep">Sâu</span></div>
  <input id="field" style="margin: 16px">
</main>
<script src="/runtime.js" data-frame="S1" data-mode="canvas"></script>
<script>
  for (const type of ['wheel', 'gesturechange', 'keydown']) window.addEventListener(type, (event) => { window.prevented = event.defaultPrevented; });
</script>
</body></html>`;

const APP_HTML = `<!doctype html><body style="margin:0"><iframe src="${FRAME}/frame.html" width="420" height="600" style="border:0;display:block"></iframe><script>
  const frame = document.querySelector('iframe');
  window.msgs = [];
  window.addEventListener('message', (event) => window.msgs.push({ origin: event.origin, fromFrame: event.source === frame.contentWindow, data: event.data }));
  window.send = (data) => frame.contentWindow.postMessage(data, '${FRAME}');
</script></body>`;

interface Received {
  origin: string;
  fromFrame: boolean;
  data: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
}
type Rect = { x: number; y: number; width: number; height: number };

let browser: Browser;
let runtime: Buffer;
let page: Page;
let frame: Frame;

beforeAll(async () => {
  runtime = await readFile(new URL('../../dist/runtime.js', import.meta.url));
  browser = await chromium.launch();
});
afterAll(async () => {
  await browser.close();
});

beforeEach(async () => {
  const context = await browser.newContext({ viewport: { width: 800, height: 700 } });
  await context.route(/^https:\/\/(app|frame)\.test\//, (route) => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin === APP) return route.fulfill({ contentType: 'text/html', body: APP_HTML });
    if (pathname === '/runtime.js') return route.fulfill({ contentType: 'text/javascript', body: runtime });
    if (pathname === '/tokens.css') return route.fulfill({ contentType: 'text/css', body: TOKENS_CSS });
    return route.fulfill({ contentType: 'text/html', body: FRAME_HTML });
  });
  page = await context.newPage();
  await page.goto(`${APP}/`);
  await page.waitForFunction(() => (window as unknown as { msgs: Received[] }).msgs.some((m) => m.data.type === 'ready'));
  frame = page.frames().find((candidate) => candidate.url().startsWith(FRAME))!;
});
afterEach(async () => {
  await page.context().close();
});

const post = (type: string, data: Record<string, unknown> = {}, envelope: Record<string, unknown> = {}) =>
  page.evaluate((message) => (window as unknown as { send: (m: unknown) => void }).send(message), { source: 'studio-app', version: PROTOCOL, type, ...data, ...envelope });

const receivedCount = () => page.evaluate(() => (window as unknown as { msgs: Received[] }).msgs.length);

/** Chạy `action`, rồi chờ tin `type` đầu tiên đến sau đó. */
async function after(type: string, action: () => Promise<unknown>): Promise<Received> {
  const from = await receivedCount();
  await action();
  const handle = await page.waitForFunction(
    ([wanted, start]) => (window as unknown as { msgs: Received[] }).msgs.slice(start as number).find((m) => m.data.type === wanted),
    [type, from] as const,
    { timeout: 5000 },
  );
  return handle.jsonValue() as Promise<Received>;
}

const settle = () => page.waitForTimeout(250);
const rectOf = (selector: string) => frame.evaluate((css) => { const { x, y, width, height } = document.querySelector(css)!.getBoundingClientRect(); return { x, y, width, height }; }, selector);
const center = (rect: Rect) => ({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
const moveOver = async (selector: string) => {
  const { x, y } = center(await rectOf(selector));
  await page.mouse.move(x, y);
  return { x, y };
};

describe('AC8: tin runtime', () => {
  it('báo ready kèm version, frame và mode, từ đúng iframe', async () => {
    const [ready] = await page.evaluate(() => (window as unknown as { msgs: Received[] }).msgs.filter((m) => m.data.type === 'ready'));
    expect(ready).toMatchObject({ origin: FRAME, fromFrame: true, data: { source: 'studio-runtime', version: PROTOCOL, frame: 'S1', mode: 'canvas' } });
  });

  it('báo lỗi JS của frame', async () => {
    const error = await after('error', () => frame.evaluate(() => { setTimeout(() => { throw new Error('hỏng rồi'); }); }));
    expect(error.data.message).toContain('hỏng rồi');
  });

  it('bỏ tin sai version, sai source hoặc loại tin lạ', async () => {
    await post('set-mode', { mode: 'inspect' }, { version: 2 });
    await post('set-mode', { mode: 'inspect' }, { source: 'studio-runtime' });
    await post('khong-co', {});
    await moveOver('.cta');
    await settle();
    expect(await page.evaluate(() => (window as unknown as { msgs: Received[] }).msgs.filter((m) => m.data.type === 'hover'))).toEqual([]);

    await post('set-mode', { mode: 'inspect' });
    const hover = await after('hover', () => page.mouse.move(100, 30));
    expect(hover.data.target.node).toBe('S1.cta');
    expect(hover.data.mode).toBe('inspect');
  });
});

describe('AC10: hit-test và chọn', () => {
  beforeEach(() => post('set-mode', { mode: 'inspect' }));

  it('hover gửi hộp của data-node gần nhất và null khi con trỏ rời iframe', async () => {
    const cta = await rectOf('.cta');
    const hover = await after('hover', () => moveOver('.cta'));
    expect(hover.data.target).toEqual({ node: 'S1.cta', rect: cta });

    // Vùng của div trung gian không có data-node: lấy node cha gần nhất; trỏ vào span con thì lấy span.
    const bare = await after('hover', () => moveOver('div'));
    expect(bare.data.target.node).toBe('S1');
    const deep = await after('hover', () => moveOver('span'));
    expect(deep.data.target.node).toBe('S1.deep');

    const out = await after('hover', () => page.mouse.move(700, 300));
    expect(out.data.target).toBeNull();
  });

  it('bấm chọn node, trả style và token, và chặn hành vi bấm thật của trang', async () => {
    const select = await after('select', async () => {
      await moveOver('.cta');
      await page.mouse.down();
      await page.mouse.up();
    });
    const info = select.data.target;
    expect(info).toMatchObject({ node: 'S1.cta', tag: 'button', text: 'Tiếp tục', role: 'Button', nav: 'S2' });
    expect(info.rect).toEqual(await rectOf('.cta'));
    expect(info.style.values).toMatchObject({
      'background-color': '#C2410C',
      color: '#FFFFFF',
      'padding-top': '8px',
      'border-radius': '8px',
      'font-size': '16px',
      'box-shadow': 'rgba(31, 29, 26, 0.12) 0px 2px 8px 0px',
    });
    expect(info.style.tokens).toEqual({
      'background-color': '--color-accent',
      color: '--color-bg',
      // Nút không có viền: màu viền là currentcolor nên vẫn khớp; panel dựa vào border-top-width để biết có viền hay không.
      'border-top-color': '--color-bg',
      'padding-top': '--space-8',
      'padding-right': '--space-8',
      'padding-bottom': '--space-8',
      'padding-left': '--space-8',
      'border-radius': '--radius-sm',
      'box-shadow': '--shadow-card',
      'font-size': '--type-body-font-size',
    });
    expect(await frame.evaluate(() => (window as unknown as { clicked?: boolean }).clicked)).toBeUndefined();
  });

  it('màu không thuộc token thì không có tên token', async () => {
    const select = await after('select', async () => {
      await moveOver('.note');
      await page.mouse.down();
      await page.mouse.up();
    });
    expect(select.data.target.style.values.color).toBe('#123456');
    expect(select.data.target.style.tokens.color).toBeUndefined();
    expect(select.data.target.text).toBe('Ghi chú cuối');
  });

  it('bấm ra ngoài mọi data-node thì select null', async () => {
    const select = await after('select', () => page.mouse.click(410, 590));
    expect(select.data.target.node).toBe('S1');
    const none = await after('select', () => frame.evaluate(() => document.querySelector('[data-node="S1"]')!.removeAttribute('data-node')).then(() => page.mouse.click(410, 590)));
    expect(none.data.target).toBeNull();
  });
});

describe('AC15: tra token ngược theo theme', () => {
  it('đổi theme khi đang chọn thì gửi lại hex và token theo theme mới, không cần chọn lại', async () => {
    await post('set-mode', { mode: 'inspect' });
    const light = await after('select', async () => {
      await moveOver('.cta');
      await page.mouse.down();
      await page.mouse.up();
    });
    expect(light.data.target.style.values).toMatchObject({ 'background-color': '#C2410C', color: '#FFFFFF' });
    expect(light.data.target.style.tokens).toMatchObject({ 'background-color': '--color-accent', color: '--color-bg' });

    const dark = await after('inspect', () => post('set-theme', { theme: 'dark' }));
    expect(dark.data.target.node).toBe('S1.cta');
    expect(dark.data.target.style.values).toMatchObject({ 'background-color': '#F58A4A', color: '#FFFFFF' });
    // Trắng không còn là --color-bg ở theme tối: chỉ còn biến nguyên thuỷ.
    expect(dark.data.target.style.tokens).toMatchObject({ 'background-color': '--color-accent', color: '--color-neutral-0' });
    expect(await frame.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
  });
});

describe('inspect-node, select-relative, clear', () => {
  it('inspect-node trả node theo id, node lạ trả null', async () => {
    expect((await after('inspect', () => post('inspect-node', { node: 'S1.note' }))).data.target.node).toBe('S1.note');
    expect((await after('inspect', () => post('inspect-node', { node: 'S9.khong' }))).data.target).toBeNull();
  });

  it('select-relative đi theo cây data-node, bỏ qua phần tử trung gian', async () => {
    const relative = async (from: string, direction: string) => (await after('inspect', () => post('select-relative', { from, direction }))).data.target.node;
    expect(await relative('S1.deep', 'parent')).toBe('S1');
    expect(await relative('S1', 'child')).toBe('S1.cta');
    expect(await relative('S1.cta', 'next')).toBe('S1.note');
    expect(await relative('S1.note', 'prev')).toBe('S1.cta');
    // Không có node liên quan thì giữ nguyên node đang chọn.
    expect(await relative('S1', 'parent')).toBe('S1');
    expect(await relative('S1.deep', 'child')).toBe('S1.deep');
    expect(await relative('S1.cta', 'prev')).toBe('S1.cta');
  });

  it('clear bỏ trạng thái đang chọn: đổi theme sau đó không gửi lại node', async () => {
    await post('inspect-node', { node: 'S1.cta' });
    await post('clear');
    const before = await receivedCount();
    await post('set-theme', { theme: 'dark' });
    await settle();
    expect(await receivedCount()).toBe(before);
  });
});

describe('Chế độ Góp ý', () => {
  it('bấm gửi anchor-hit kèm điểm bấm và node gần nhất, không gửi select', async () => {
    await post('set-mode', { mode: 'comment' });
    const hit = await after('anchor-hit', () => page.mouse.click(60, 30));
    expect(hit.data.point).toEqual({ x: 60, y: 30 });
    expect(hit.data.target).toEqual({ node: 'S1.cta', rect: await rectOf('.cta'), text: 'Tiếp tục' });
    expect((await page.evaluate(() => (window as unknown as { msgs: Received[] }).msgs.filter((m) => m.data.type === 'select'))).length).toBe(0);
    expect(await frame.evaluate(() => (window as unknown as { clicked?: boolean }).clicked)).toBeUndefined();
  });

  it('ở chế độ Xem bấm không bị chặn', async () => {
    await page.mouse.click(60, 30);
    expect(await frame.evaluate(() => (window as unknown as { clicked?: boolean }).clicked)).toBe(true);
  });
});

describe('AC15: chế độ Prototype', () => {
  const hotspotsOf = (received: Received) => received.data.hotspots as Array<{ rect: Rect; radius: number; target: string; transition: string; node: string; label: string }>;
  const clicked = () => frame.evaluate(() => (window as unknown as { clicked?: boolean }).clicked);

  it('vào Prototype thì gửi hotspots: rect trong toạ độ frame, radius, target, node, nhãn', async () => {
    const received = await after('hotspots', () => post('set-mode', { mode: 'prototype' }));
    expect(received.data.mode).toBe('prototype');
    expect(hotspotsOf(received)).toEqual([{ rect: await rectOf('.cta'), radius: 8, target: 'S2', transition: 'slide', node: 'S1.cta', label: 'Tiếp tục' }]);
  });

  it('bấm [data-nav] gửi nav {target, node, transition} và chặn click thật của trang', async () => {
    await post('set-mode', { mode: 'prototype' });
    const nav = await after('nav', () => page.mouse.click(60, 30));
    expect(nav.data).toMatchObject({ target: 'S2', node: 'S1.cta', transition: 'slide', mode: 'prototype' });
    expect(await clicked()).toBeUndefined();
  });

  it('data-nav-transition hợp lệ được chuyển về, giá trị lạ thì về slide', async () => {
    await post('set-mode', { mode: 'prototype' });
    await frame.evaluate(() => document.querySelector('.cta')!.setAttribute('data-nav-transition', 'fade'));
    expect((await after('nav', () => page.mouse.click(60, 30))).data.transition).toBe('fade');
    await frame.evaluate(() => document.querySelector('.cta')!.setAttribute('data-nav-transition', 'xoay'));
    expect((await after('nav', () => page.mouse.click(60, 30))).data.transition).toBe('slide');
  });

  it('bấm vùng chết gửi dead-click kèm điểm bấm và danh sách hotspot', async () => {
    await post('set-mode', { mode: 'prototype' });
    const dead = await after('dead-click', () => page.mouse.click(400, 400));
    expect(dead.data.point).toEqual({ x: 400, y: 400 });
    expect(hotspotsOf(dead).map((hotspot) => hotspot.target)).toEqual(['S2']);
    expect(await clicked()).toBeUndefined();
  });

  const hintOf = (selector: string) => frame.evaluate((css) => {
    const element = document.querySelector(css)!;
    const style = getComputedStyle(element);
    return { hint: element.getAttribute('data-studio-hint'), color: style.outlineColor, width: style.outlineWidth, offset: style.outlineOffset };
  }, selector);

  it('bấm vùng chết loé viền accent 2 px nới 2 px quanh [data-nav] trong 400 ms rồi tắt', async () => {
    await post('set-mode', { mode: 'prototype', accent: '#2F6BFF' });
    await after('dead-click', () => page.mouse.click(400, 400));
    expect(await hintOf('.cta')).toEqual({ hint: 'out', color: 'rgb(47, 107, 255)', width: '2px', offset: '2px' });
    await page.waitForTimeout(250);
    expect((await hintOf('.cta')).hint).toBe('out');
    await page.waitForTimeout(300);
    expect((await hintOf('.cta')).hint).toBeNull();
  });

  it('vùng sát chữ bên cạnh dùng outline-offset âm (C7)', async () => {
    await frame.evaluate(() => {
      const line = document.createElement('p');
      line.innerHTML = 'Chưa có tài khoản?<a class="tight" data-nav="S4">Đăng ký</a>';
      document.querySelector('main')!.append(line);
    });
    await post('set-mode', { mode: 'prototype', accent: '#2F6BFF' });
    await after('dead-click', () => page.mouse.click(400, 400));
    expect(await hintOf('.tight')).toMatchObject({ hint: 'in', offset: '-2px' });
    expect((await hintOf('.cta')).hint).toBe('out');
  });

  it('accent không phải màu CSS thì bỏ qua, không loé', async () => {
    await post('set-mode', { mode: 'prototype', accent: 'red}body{display:none' });
    await after('dead-click', () => page.mouse.click(400, 400));
    expect((await hintOf('.cta')).hint).toBeNull();
    expect(await frame.evaluate(() => getComputedStyle(document.body).display)).toBe('block');
  });

  it('bấm [data-nav] không loé viền', async () => {
    await post('set-mode', { mode: 'prototype', accent: '#2F6BFF' });
    await after('nav', () => page.mouse.click(60, 30));
    expect((await hintOf('.cta')).hint).toBeNull();
  });

  it('.scroll cuộn và resize thì gửi lại hotspots', async () => {
    await frame.evaluate(() => {
      const scroll = document.createElement('div');
      scroll.className = 'scroll';
      scroll.style.cssText = 'position:fixed;top:300px;left:0;width:200px;height:100px;overflow:auto';
      scroll.innerHTML = '<a data-nav="S3" style="display:block;width:100px;height:40px;margin-top:20px">Đi</a><div style="height:400px"></div>';
      document.body.append(scroll);
    });
    await post('set-mode', { mode: 'prototype' });
    await settle();
    const scrolled = await after('hotspots', () => frame.evaluate(() => { document.querySelector('.scroll')!.scrollTop = 30; }));
    expect(hotspotsOf(scrolled).find((hotspot) => hotspot.target === 'S3')?.rect.y).toBe(290);

    const resized = await after('hotspots', () => page.evaluate(() => { document.querySelector('iframe')!.width = '300'; }));
    expect(hotspotsOf(resized).map((hotspot) => hotspot.target)).toEqual(['S2', 'S3']);
  });

  it('ở chế độ Xem và Inspect không gửi nav, dead-click hay hotspots', async () => {
    await page.mouse.click(60, 30);
    await post('set-mode', { mode: 'inspect' });
    await page.mouse.click(400, 400);
    await settle();
    const types = await page.evaluate(() => (window as unknown as { msgs: Received[] }).msgs.map((m) => m.data.type));
    expect(types.filter((type) => ['nav', 'dead-click', 'hotspots'].includes(type))).toEqual([]);
  });
});

describe('AC19: giải neo', () => {
  it('resolve-anchors trả hộp theo node và theo chữ', async () => {
    const answer = await after('anchors-resolved', () =>
      post('resolve-anchors', {
        anchors: [
          { id: 'a', node: 'S1.cta', textQuote: 'Tiếp tục' },
          { id: 'b', node: 'S1.da-xoa', textQuote: 'Ghi chú cuối' },
          { id: 'c', node: 'S1.da-xoa', textQuote: 'Không còn chữ này' },
          { id: 'd', node: 'S1.da-xoa' },
          { bad: true },
        ],
      }),
    );
    const cta = await rectOf('.cta');
    const note = await rectOf('.note');
    expect(answer.data.results).toEqual([
      { id: 'a', byNode: cta, byText: cta },
      { id: 'b', byNode: null, byText: note },
      { id: 'c', byNode: null, byText: null },
      { id: 'd', byNode: null, byText: null },
    ]);
  });
});

describe('AC10: chuyển tiếp cử chỉ', () => {
  it('wheel thường được chuyển về kèm toạ độ và bị preventDefault', async () => {
    const { x, y } = await moveOver('.cta');
    const wheel = await after('wheel', () => page.mouse.wheel(12, 40));
    expect(wheel.data).toMatchObject({ deltaX: 12, deltaY: 40, deltaMode: 0, clientX: x, clientY: y, ctrlKey: false, altKey: false });
    expect(await frame.evaluate(() => (window as unknown as { prevented?: boolean }).prevented)).toBe(true);
  });

  it('wheel + Control (chụm) được chuyển về và trang không bị zoom', async () => {
    await moveOver('.cta');
    await page.keyboard.down('Control');
    const wheel = await after('wheel', () => page.mouse.wheel(0, -50));
    await page.keyboard.up('Control');
    expect(wheel.data).toMatchObject({ deltaY: -50, ctrlKey: true });
    expect(await frame.evaluate(() => (window as unknown as { prevented?: boolean }).prevented)).toBe(true);
    expect(await frame.evaluate(() => visualViewport!.scale)).toBe(1);
  });

  it('gesturestart/change/end được chuyển về với scale, rotation, toạ độ và bị preventDefault', async () => {
    const fire = (type: string, extra: Record<string, number>) =>
      frame.evaluate(([name, fields]) => document.body.dispatchEvent(Object.assign(new Event(name as string, { bubbles: true, cancelable: true }), fields)), [type, extra] as const);
    const start = await after('gesture', () => fire('gesturestart', { scale: 1, rotation: 0, clientX: 30, clientY: 40 }));
    expect(start.data).toMatchObject({ phase: 'start', scale: 1, rotation: 0, clientX: 30, clientY: 40 });
    const change = await after('gesture', () => fire('gesturechange', { scale: 1.5, rotation: 3, clientX: 31, clientY: 41 }));
    expect(change.data).toMatchObject({ phase: 'change', scale: 1.5, rotation: 3, clientX: 31, clientY: 41 });
    expect(await frame.evaluate(() => (window as unknown as { prevented?: boolean }).prevented)).toBe(true);
    const end = await after('gesture', () => fire('gestureend', { scale: 1.5, rotation: 3, clientX: 31, clientY: 41 }));
    expect(end.data.phase).toBe('end');
  });

  it('gesture thiếu toạ độ thì lấy vị trí con trỏ gần nhất', async () => {
    const { x, y } = await moveOver('.note');
    const change = await after('gesture', () => frame.evaluate(() => document.body.dispatchEvent(Object.assign(new Event('gesturechange', { bubbles: true, cancelable: true }), { scale: 2 }))));
    expect(change.data).toMatchObject({ scale: 2, rotation: 0, clientX: x, clientY: y });
  });

  it('phím keydown/keyup được chuyển về có phase và bị preventDefault', async () => {
    await page.mouse.click(300, 300);
    const down = await after('key', () => page.keyboard.down('Alt'));
    expect(down.data).toMatchObject({ phase: 'down', key: 'Alt', code: 'AltLeft', altKey: true, repeat: false });
    expect(await frame.evaluate(() => (window as unknown as { prevented?: boolean }).prevented)).toBe(true);
    const up = await after('key', () => page.keyboard.up('Alt'));
    expect(up.data).toMatchObject({ phase: 'up', key: 'Alt', altKey: false });
  });

  it('đang gõ trong ô nhập thì phím yên, tổ hợp Control vẫn chuyển về', async () => {
    await frame.focus('#field');
    const before = await receivedCount();
    await page.keyboard.type('ab');
    await settle();
    expect(await receivedCount()).toBe(before);
    expect(await frame.inputValue('#field')).toBe('ab');

    const combo = await after('key', async () => {
      await page.keyboard.down('Control');
      await page.keyboard.press('k');
    });
    expect(combo.data).toMatchObject({ phase: 'down', ctrlKey: true });
    await page.keyboard.up('Control');
  });
});
