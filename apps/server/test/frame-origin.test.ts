import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REF, FakeRenderer, boot, cleanup, http, makeHome, stopAll } from './harness.js';
import type { RunningServer } from '../src/main.js';

let home: string;
let dir: string;
let server: RunningServer;
const frame = (path: string, options?: Parameters<typeof http>[2]) => http(server.framePort, path, options);
const SCRIPT = /<script src="\/__studio\/runtime\.js"[^>]*><\/script>/;

beforeAll(async () => {
  const made = await makeHome();
  home = made.home;
  dir = made.projectDir;
  server = await boot(home, { core: { renderer: new FakeRenderer({ concurrency: 2 }) } });
});
afterAll(async () => {
  await stopAll();
  await cleanup(home);
});

describe('AC18: frame origin 4318', () => {
  it('AC18: mọi .html có thẻ script runtime ngay trước </body>, kèm data-frame', async () => {
    for (const [file, id] of [['screens/S07/index.html', 'S07'], ['screens/S07/het-gio.html', 'S07@het-gio'], ['screens/S01/index.html', 'S01']] as const) {
      const res = await frame(`/${REF}/${file}`);
      expect(res.status, file).toBe(200);
      expect(String(res.headers['content-type'])).toContain('text/html');
      const script = SCRIPT.exec(res.body);
      expect(script, file).not.toBeNull();
      expect(script?.[0]).toContain(`data-frame="${id}"`);
      expect(script?.[0]).toContain('data-mode="canvas"');
      expect(res.body.slice((script?.index ?? 0) + (script?.[0].length ?? 0)).trimStart().startsWith('</body>'), file).toBe(true);
      expect(res.body.match(/__studio\/runtime\.js/g)).toHaveLength(1);
    }
  });

  it('AC18: file nguồn trên đĩa không chứa script runtime', async () => {
    expect(await readFile(join(dir, 'screens/S07/index.html'), 'utf8')).not.toContain('__studio');
  });

  it('AC18: .html có phần mở rộng hoa/không nằm trong frame (system/) cũng được chèn', async () => {
    const res = await frame(`/${REF}/system/colors.html`);
    if (res.status === 200) expect(res.body).toMatch(SCRIPT);
    else expect(res.status).toBe(404);
  });

  it('AC18: mọi response có header CSP chỉ cho phép cùng origin, kể cả file không phải HTML, runtime và lỗi', async () => {
    const paths = [`/${REF}/screens/S07/index.html`, `/${REF}/system/tokens.css`, `/${REF}/project.json`, '/__studio/runtime.js', `/${REF}/khong-co.html`, `/${REF}/../x`];
    for (const path of paths) {
      const res = await frame(path);
      const csp = String(res.headers['content-security-policy']);
      expect(csp, path).toContain("default-src 'self'");
      expect(csp, path).toContain("img-src 'self' data:");
      expect(csp, path).not.toMatch(/https?:|\*/);
    }
  });

  it('AC18: runtime.js do packages/frame-runtime build ra được phục vụ', async () => {
    const res = await frame('/__studio/runtime.js');
    expect(res.status).toBe(200);
    expect(String(res.headers['content-type'])).toMatch(/javascript/);
    const built = await readFile(join(import.meta.dirname, '../../../packages/frame-runtime/dist/runtime.js'), 'utf8');
    expect(res.body).toBe(built);
  });

  it('AC18: file không phải HTML (css) được phục vụ nguyên văn, không chèn script', async () => {
    const res = await frame(`/${REF}/system/tokens.css`);
    expect(res.status).toBe(200);
    expect(res.body).toBe(await readFile(join(dir, 'system/tokens.css'), 'utf8'));
  });

  it.each([
    ['../ thô', `/${REF}/../../../../../etc/passwd`],
    ['../ về workspace khác', `/${REF}/screens/../../../../workspace.json`],
    ['%2e%2e%2f', `/${REF}/%2e%2e%2f%2e%2e%2f%2e%2e%2fworkspace.json`],
    ['..%2f', `/${REF}/..%2f..%2fworkspace.json`],
    ['%2e%2e/', `/${REF}/%2e%2e/%2e%2e/workspace.json`],
    ['dấu gạch chéo ngược', `/${REF}/..%5c..%5cworkspace.json`],
    ['NUL', `/${REF}/screens%00/S01/index.html`],
    ['__studio lạ', '/__studio/../../etc/passwd'],
  ])('AC18: path traversal (%s) nhận 403 hoặc 404 và không lộ nội dung', async (_name, path) => {
    const res = await frame(path);
    expect([403, 404]).toContain(res.status);
    expect(res.body).not.toContain('root:');
    expect(res.body).not.toContain('"slug"');
  });

  it('AC18: dotfile bị từ chối (.gitignore, .studio/)', async () => {
    expect([403, 404]).toContain((await frame(`/${REF}/.gitignore`)).status);
    expect([403, 404]).toContain((await frame(`/${REF}/.studio/snapshots/S01/x/light@2x.png`)).status);
  });

  it('AC18: file không có thật 404; chỉ GET được nhận', async () => {
    expect((await frame(`/${REF}/screens/S01/khong-co.png`)).status).toBe(404);
    expect((await frame(`/${REF}/screens/S01/index.html`, { method: 'POST', body: {} })).status).toBeGreaterThanOrEqual(400);
    expect((await frame(`/${REF}/screens/S01/index.html`, { method: 'DELETE' })).status).toBeGreaterThanOrEqual(400);
  });

  it('AC18: 4317 phục vụ app, không phục vụ file project; 4318 không có API', async () => {
    expect((await http(server.framePort, '/api/workspaces')).status).toBe(404);
    const onApp = await http(server.port, `/${REF}/screens/S01/index.html`);
    expect(onApp.body).not.toContain('<html');
  });
});
