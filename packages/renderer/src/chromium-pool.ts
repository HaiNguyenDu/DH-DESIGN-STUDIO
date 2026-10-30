import { access, readFile } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { collectFrameFacts, runChecks } from '@studio/checks';
import { injectRuntime, RUNTIME_ROUTE, runtimeFile } from '@studio/frame-runtime';
import { chromium, type Browser, type BrowserContext } from 'playwright';
import { collectNodes } from './node-map.js';
import { buildPng1x, buildSnapshotImages } from './snapshot-images.js';
import { RenderError, type FrameRenderer, type RenderOutput, type RenderRequest } from './types.js';

export interface ChromiumPoolOptions {
  /** Số page song song (docs/04 mục 5.2: 2 đến 4). */
  pages?: number;
  /** Quá thời gian này thì frame bị coi là treo. */
  jobTimeoutMs?: number;
}

const DEFAULT_PAGES = 3;
const DEFAULT_TIMEOUT_MS = 10_000;
const DEVICE_SCALE_FACTOR = 2;
const CLOSE_GRACE_MS = 3_000;

const withTimeout = <T>(work: Promise<T>, ms: number, onTimeout: () => Error): Promise<T> =>
  new Promise((resolvePromise, reject) => {
    const timer = setTimeout(() => reject(onTimeout()), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolvePromise(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error as Error);
      },
    );
  });

/** Một Chromium sống lâu, mỗi lần chụp mở một context riêng để cache và trạng thái không dính sang frame khác. */
export class ChromiumPool implements FrameRenderer {
  readonly concurrency: number;
  readonly #timeoutMs: number;
  #browser: Browser | undefined;
  #launching: Promise<Browser> | undefined;
  #closed = false;

  constructor(options: ChromiumPoolOptions = {}) {
    this.concurrency = options.pages ?? DEFAULT_PAGES;
    this.#timeoutMs = options.jobTimeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  async start(): Promise<void> {
    await this.#ensureBrowser();
  }

  async close(): Promise<void> {
    this.#closed = true;
    const browser = this.#browser ?? (await this.#launching?.catch(() => undefined));
    this.#browser = undefined;
    this.#launching = undefined;
    if (browser) await browser.close().catch(() => undefined);
  }

  async render(request: RenderRequest): Promise<RenderOutput> {
    const file = relative(request.projectDir, request.file).split(sep).join('/');
    try {
      await access(request.file);
    } catch {
      throw new RenderError('FILE_MISSING', file, `Không tìm thấy file ${file}`);
    }
    try {
      return await this.#renderOnce(request, file);
    } catch (error) {
      // Chromium chết giữa chừng (không phải lỗi của frame): thử lại một lần trên trình duyệt mới.
      if (!this.#closed && this.#browser && !this.#browser.isConnected()) {
        this.#browser = undefined;
        return await this.#renderOnce(request, file);
      }
      throw error;
    }
  }

  async #ensureBrowser(): Promise<Browser> {
    if (this.#closed) throw new Error('Renderer pool đã đóng');
    if (this.#browser?.isConnected()) return this.#browser;
    // Người dùng pool tự đóng Chromium khi nhận tín hiệu; để Playwright bắt thì nó gọi process.exit(130) tranh với họ.
    this.#launching ??= chromium.launch({ headless: true, handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false }).then(
      (browser) => {
        this.#browser = browser;
        this.#launching = undefined;
        browser.on('disconnected', () => {
          if (this.#browser === browser) this.#browser = undefined;
        });
        return browser;
      },
      (error: unknown) => {
        this.#launching = undefined;
        throw error;
      },
    );
    return this.#launching;
  }

  async #renderOnce(request: RenderRequest, file: string): Promise<RenderOutput> {
    let browser: Browser;
    try {
      browser = await this.#ensureBrowser();
    } catch (error) {
      throw new RenderError('RENDER_FAILED', file, `Không mở được Chromium (đã chạy "npx playwright install chromium" chưa?): ${(error as Error).message}`);
    }

    let context: BrowserContext | undefined;
    const work = (async (): Promise<RenderOutput> => {
      context = await browser.newContext({
        viewport: { width: request.width, height: request.height },
        deviceScaleFactor: DEVICE_SCALE_FACTOR,
        colorScheme: request.theme,
        serviceWorkers: 'block',
      });
      const root = resolve(request.projectDir);
      const frameUrl = pathToFileURL(request.file).href;
      // Chỉ cho đọc file trong project: mọi tài nguyên từ mạng và file ngoài project bị chặn (luật C-ASSET-05).
      // HTML của frame và runtime được phục vụ như frame origin (docs/04 mục 4), để chờ được `ready` của runtime.
      await context.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.protocol !== 'file:') return route.abort('blockedbyclient');
        if (url.pathname === RUNTIME_ROUTE) return route.fulfill({ contentType: 'text/javascript', body: await readFile(runtimeFile) });
        if (url.href === frameUrl && route.request().resourceType() === 'document') {
          return route.fulfill({ contentType: 'text/html; charset=utf-8', body: injectRuntime(await readFile(request.file, 'utf8'), request.frame) });
        }
        return (fileURLToPath(url) + sep).startsWith(root + sep) ? route.continue() : route.abort('blockedbyclient');
      });
      const page = await context.newPage();
      const scriptErrors: string[] = [];
      page.on('pageerror', (error) => scriptErrors.push(error.message));

      await page.goto(frameUrl, { waitUntil: 'load', timeout: this.#timeoutMs });
      await page.evaluate((theme) => document.documentElement.setAttribute('data-theme', theme), request.theme);
      // Runtime báo font và ảnh đã tải xong thì mới chụp (docs/04 mục 5.2).
      await page.evaluate(async () => {
        const studio = (window as unknown as { __studio?: { whenReady: () => Promise<void> } }).__studio;
        if (!studio) throw new Error('Runtime của frame không nạp được');
        await studio.whenReady();
      });
      if (scriptErrors.length > 0) throw new RenderError('RENDER_SCRIPT_ERROR', file, `Lỗi script trong frame: ${scriptErrors[0]}`);

      const png = await page.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' });
      const ref = { frame: request.frame, version: request.version, theme: request.theme };
      const nodes = await collectNodes(page, ref);
      const checks = await runChecks(page, {
        frame: request.frame,
        version: request.version,
        theme: request.theme,
        device: request.device,
        projectDir: request.projectDir,
        ...(request.colorOnly !== undefined && { colorOnly: request.colorOnly }),
      });
      const facts = request.facts ? await collectFrameFacts(page, ref) : undefined;
      const images = await buildSnapshotImages(png, request.width, request.height);
      return { images, ...(request.png1x && { png1x: await buildPng1x(png, request.width, request.height) }), checks, nodes, ...(facts && { facts }) };
    })();

    try {
      return await withTimeout(work, this.#timeoutMs, () => new RenderError('RENDER_TIMEOUT', file, `Frame không phản hồi sau ${this.#timeoutMs} ms`));
    } catch (error) {
      throw error instanceof RenderError
        ? error
        : new RenderError('RENDER_FAILED', file, (error as Error).message.split('\n')[0] ?? 'Render lỗi');
    } finally {
      work.catch(() => undefined);
      if (context) await this.#closeContext(context, browser);
    }
  }

  /** Đóng context. Trang treo mà đóng không xong thì bỏ cả trình duyệt này, lần chụp sau mở cái mới. */
  async #closeContext(context: BrowserContext, browser: Browser): Promise<void> {
    const closed = await withTimeout(context.close().then(() => true), CLOSE_GRACE_MS, () => new Error('close timeout')).catch(() => false);
    if (closed) return;
    if (this.#browser === browser) this.#browser = undefined;
    await withTimeout(browser.close(), CLOSE_GRACE_MS, () => new Error('browser close timeout')).catch(() => undefined);
  }
}
