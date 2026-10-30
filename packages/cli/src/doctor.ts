import { access, constants, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, join, resolve, sep } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { chromium, type Browser } from 'playwright';
import { ProjectSchema } from '@studio/contract';
import { projectsDir, readServerInfo, workspacesDir } from '@studio/core';
import { pidAlive } from './backend/server.js';
import { charsetFor } from './charsets.js';

/** Một mục của `studio doctor`. `fix` chỉ có khi `ok` là false. */
export interface DoctorItem {
  id: string;
  ok: boolean;
  detail: string;
  fix?: string;
}

/** Tham số đo, để test giả lập môi trường hỏng: mặc định là Node đang chạy, cổng 4317/4318 và Chromium của Playwright. */
export interface DoctorOptions {
  nodeVersion?: string;
  ports?: readonly [number, number];
  chromiumExecutable?: string;
}

export const DEFAULT_PORTS = [4317, 4318] as const;
const HOST = '127.0.0.1';
const MIN_NODE_MAJOR = 22;
const FONT_WAIT_MS = 5000;
/** Thứ tự link của frame (docs/03 mục 6.1): tokens, base, components; `fonts.css` là nơi khai báo @font-face. */
const PROJECT_CSS = ['tokens.css', 'base.css', 'components.css', 'fonts.css'];

const firstLine = (error: unknown) => (error instanceof Error ? error.message : String(error)).split('\n')[0] ?? '';
const exists = (path: string) => stat(path).then(() => true, () => false);

export function checkNode(version: string): DoctorItem {
  const major = Number.parseInt(version.split('.')[0] ?? '', 10);
  return major >= MIN_NODE_MAJOR
    ? { id: 'node', ok: true, detail: `Node ${version}` }
    : { id: 'node', ok: false, detail: `Node ${version}, cần từ ${MIN_NODE_MAJOR} trở lên`, fix: `Cài Node ${MIN_NODE_MAJOR} trở lên (nvm install ${MIN_NODE_MAJOR}).` };
}

/** Quyền ghi `$STUDIO_HOME`: ghi rồi xoá một file thử. Thư mục chưa có thì xét thư mục cha gần nhất đã có (Studio sẽ tạo khi chạy). */
export async function checkStudioHome(home: string): Promise<DoctorItem> {
  const id = 'studio-home';
  let existing = home;
  while (!(await exists(existing))) existing = dirname(existing);
  try {
    if (!(await stat(existing)).isDirectory()) throw new Error(`${existing} không phải thư mục`);
    if (existing === home) {
      const probe = join(home, `.doctor-${process.pid}`);
      await writeFile(probe, '');
      await rm(probe, { force: true });
      return { id, ok: true, detail: `Ghi được vào ${home}` };
    }
    await access(existing, constants.W_OK);
    return { id, ok: true, detail: `${home} chưa có, tạo được trong ${existing}` };
  } catch (error) {
    return {
      id,
      ok: false,
      detail: `Không ghi được vào ${existing}: ${firstLine(error)}`,
      fix: `Cấp quyền ghi cho thư mục (chmod u+w "${existing}") hoặc đặt STUDIO_HOME sang thư mục khác.`,
    };
  }
}

const tryListen = (port: number): Promise<'free' | 'busy' | string> =>
  new Promise((done) => {
    const probe = createServer();
    probe.once('error', (error: NodeJS.ErrnoException) => done(error.code === 'EADDRINUSE' ? 'busy' : firstLine(error)));
    probe.listen(port, HOST, () => probe.close(() => done('free')));
  });

/** Cổng còn trống, hoặc đang do Studio dùng (`server.json` của `home` có pid còn sống giữ đúng cổng đó). */
export async function checkPort(home: string, port: number): Promise<DoctorItem> {
  const id = `port-${port}`;
  const state = await tryListen(port);
  if (state === 'free') return { id, ok: true, detail: `Cổng ${port} còn trống` };
  if (state === 'busy') {
    const info = await readServerInfo(home);
    if (info && pidAlive(info.pid) && (info.port === port || info.framePort === port)) return { id, ok: true, detail: `Cổng ${port} đang do Studio dùng (pid ${info.pid})` };
    return {
      id,
      ok: false,
      detail: `Cổng ${port} đang bị tiến trình khác chiếm`,
      fix: `Tắt tiến trình đang giữ cổng (lsof -i :${port}) rồi chạy lại Studio.`,
    };
  }
  return { id, ok: false, detail: `Không kiểm được cổng ${port}: ${state}`, fix: `Kiểm quyền mạng cục bộ rồi thử lại (cổng ${port}).` };
}

/** Mở Chromium của Playwright rồi mở một trang. Trả trình duyệt đang mở cho bước kiểm font. */
export async function openChromium(executable?: string): Promise<{ item: DoctorItem; browser?: Browser }> {
  try {
    const browser = await chromium.launch({ headless: true, ...(executable !== undefined && { executablePath: executable }) });
    await (await browser.newPage()).close();
    return { item: { id: 'chromium', ok: true, detail: `Chromium ${browser.version()} mở được` }, browser };
  } catch (error) {
    return { item: { id: 'chromium', ok: false, detail: `Không mở được Chromium: ${firstLine(error)}`, fix: 'Chạy "npx playwright install chromium".' } };
  }
}

export interface ProjectEntry {
  ref: string;
  dir: string;
}

/** Mọi project dưới `$STUDIO_HOME/workspaces/*\/projects/*` có `project.json`, theo thứ tự tên. */
export async function listProjects(home: string): Promise<ProjectEntry[]> {
  const names = (dir: string) => readdir(dir).then((list) => list.sort(), () => [] as string[]);
  const found: ProjectEntry[] = [];
  for (const workspace of await names(workspacesDir(home))) {
    for (const slug of await names(projectsDir(home, workspace))) {
      const dir = join(projectsDir(home, workspace), slug);
      if (await exists(join(dir, 'project.json'))) found.push({ ref: `${workspace}/${slug}`, dir });
    }
  }
  return found;
}

const FONT_FIX = 'Đóng gói font phủ đủ glyph của contentLanguage (tiếng Việt cần đủ dấu chồng) vào system/fonts/ và khai @font-face cho đủ các subset.';

/**
 * Font của project phủ đủ bộ ký tự của `contentLanguage`. Nạp CSS của project vào một trang Chromium, vẽ từng ký tự bằng từng
 * `font-family` trong token `--type-*-font-family` (và font của body), rồi hỏi CDP `CSS.getPlatformFontsForNode`: ký tự nào
 * có glyph vẽ bằng font ngoài danh sách khai báo là ký tự rơi về font dự phòng (cùng cách đo của C-ASSET-03).
 */
export async function checkProjectFonts(browser: Browser, { ref, dir }: ProjectEntry): Promise<DoctorItem> {
  const id = `fonts:${ref}`;
  let project;
  try {
    project = ProjectSchema.parse(JSON.parse(await readFile(join(dir, 'project.json'), 'utf8')));
  } catch (error) {
    return { id, ok: false, detail: `project.json không đọc được: ${firstLine(error)}`, fix: 'Sửa project.json rồi chạy lại.' };
  }
  const { name: charsetName, chars } = charsetFor(project.contentLanguage);

  const sheets: string[] = [];
  const tokens = new Set<string>();
  for (const file of PROJECT_CSS) {
    const path = join(dir, 'system', file);
    if (!(await exists(path))) continue;
    sheets.push(file);
    for (const match of (await readFile(path, 'utf8')).matchAll(/(--type-[a-z0-9-]*font-family)\s*:/g)) tokens.add(match[1] as string);
  }

  const root = resolve(dir);
  const probeUrl = pathToFileURL(join(root, 'system', '.doctor-probe.html')).href;
  const html = `<!doctype html><html lang="${project.contentLanguage}" data-theme="light"><head><meta charset="utf-8">${sheets
    .map((file) => `<link rel="stylesheet" href="${file}">`)
    .join('')}</head><body></body></html>`;

  const context = await browser.newContext({ serviceWorkers: 'block' });
  try {
    // Chỉ cho đọc file trong project, như renderer: font nào ngoài project hay trên mạng thì không nạp được.
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.protocol !== 'file:') return route.abort('blockedbyclient');
      if (url.href === probeUrl) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
      return (fileURLToPath(url) + sep).startsWith(root + sep) ? route.continue() : route.abort('blockedbyclient');
    });
    const page = await context.newPage();
    await page.goto(probeUrl, { waitUntil: 'load' });

    const prepared = await page.evaluate(
      async ({ chars, tokens, wait }) => {
        const MARK = 'data-doctor-char';
        const families: string[] = [];
        for (const token of [null, ...tokens]) {
          const row = document.createElement('div');
          if (token) row.style.fontFamily = `var(${token})`;
          document.body.append(row);
          const family = getComputedStyle(row).fontFamily;
          if (families.includes(family)) {
            row.remove();
            continue;
          }
          families.push(family);
          for (const char of chars) {
            const span = document.createElement('span');
            span.setAttribute(MARK, char);
            span.textContent = char;
            row.append(span);
          }
        }
        await Promise.all(families.map((family) => document.fonts.load(`400 16px ${family}`, chars.join('')).catch(() => [])));
        await Promise.race([document.fonts.ready, new Promise((done) => setTimeout(done, wait))]);
        return { families, declared: Array.from(document.fonts, (face) => face.family.replace(/^["']|["']$/g, '').toLowerCase()) };
      },
      { chars, tokens: [...tokens], wait: FONT_WAIT_MS },
    );

    const session = await context.newCDPSession(page);
    const missing = new Map<string, string[]>();
    try {
      await session.send('DOM.enable');
      await session.send('CSS.enable');
      const { root: document } = await session.send('DOM.getDocument', { depth: 0 });
      const { nodeIds } = await session.send('DOM.querySelectorAll', { nodeId: document.nodeId, selector: '[data-doctor-char]' });
      if (nodeIds.length !== prepared.families.length * chars.length) throw new Error(`Đo font: tìm thấy ${nodeIds.length} ký tự, cần ${prepared.families.length * chars.length}`);
      const declared = new Set(prepared.declared);
      await Promise.all(
        nodeIds.map(async (nodeId, index) => {
          const { fonts } = await session.send('CSS.getPlatformFontsForNode', { nodeId });
          if (!fonts.some((font) => font.glyphCount > 0 && !font.isCustomFont && !declared.has(font.familyName.toLowerCase()))) return;
          const family = prepared.families[Math.floor(index / chars.length)] as string;
          missing.set(family, [...(missing.get(family) ?? []), chars[index % chars.length] as string]);
        }),
      );
    } finally {
      await session.detach().catch(() => undefined);
    }

    if (missing.size === 0) return { id, ok: true, detail: `Font phủ đủ ${chars.length} ký tự của ${charsetName} (${prepared.families.join('; ')})` };
    const lines = [...missing].map(([family, list]) => `${family}: thiếu ${list.length}/${chars.length} ký tự (${list.slice(0, 24).join(' ')}${list.length > 24 ? ' …' : ''})`);
    return { id, ok: false, detail: `Ký tự rơi về font dự phòng, bộ ký tự ${charsetName}. ${lines.join('; ')}`, fix: FONT_FIX };
  } catch (error) {
    return { id, ok: false, detail: `Không đo được font: ${firstLine(error)}`, fix: 'Chạy lại; nếu vẫn lỗi, kiểm các file CSS và font trong system/.' };
  } finally {
    await context.close().catch(() => undefined);
  }
}

export const unavailableFonts = ({ ref }: ProjectEntry): DoctorItem => ({
  id: `fonts:${ref}`,
  ok: false,
  detail: 'Chưa kiểm được font vì Chromium không mở được',
  fix: 'Sửa mục chromium trước rồi chạy lại.',
});

export async function runDoctor(home: string, options: DoctorOptions = {}): Promise<DoctorItem[]> {
  const [appPort, framePort] = options.ports ?? DEFAULT_PORTS;
  const items: DoctorItem[] = [checkNode(options.nodeVersion ?? process.versions.node), await checkStudioHome(home)];
  const { item: browserItem, browser } = await openChromium(options.chromiumExecutable);
  items.push(browserItem, await checkPort(home, appPort), await checkPort(home, framePort));
  try {
    for (const entry of await listProjects(home)) items.push(browser ? await checkProjectFonts(browser, entry) : unavailableFonts(entry));
  } finally {
    await browser?.close().catch(() => undefined);
  }
  return items;
}
