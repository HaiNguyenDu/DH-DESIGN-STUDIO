/* global document, window, Node, requestAnimationFrame -- chỉ dùng trong hàm chạy trong page (page.evaluate) */
// Đo p95 từng bước của đường kiểm (docs/05, research "Kỹ thuật đo cho các luật kiểm khó") trên kiến trúc hiện tại:
// mỗi job là một cặp (phiên bản, theme), mỗi job mở một context và một page riêng.
// Dùng: node scripts/bench-checks.mjs [--runs 20] [--json đường-dẫn.json]
// Cần build trước: npm run prepare:dist
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { injectRuntime, RUNTIME_ROUTE, runtimeFile } from '@studio/frame-runtime';
import { ChromiumPool } from '@studio/renderer';
import { chromium } from 'playwright';
import { PNG } from 'pngjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const option = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
const RUNS = Number(option('--runs', '20'));
const JSON_OUT = option('--json', undefined);
const WARMUP = 2;
const THEMES = ['light', 'dark'];
const WIDTH = 412;
const HEIGHT = 892;
const DEVICE_SCALE_FACTOR = 2;
const TOTAL_BUDGET_MS = 3000;
const FONTS_BUDGET_MS = 500;

const percentile = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
};
const timed = async (work) => {
  const start = performance.now();
  const value = await work();
  return [performance.now() - start, value];
};

// --- Frame mẫu -------------------------------------------------------------------------------------------------

const head = (title) => `<!doctype html>
<html lang="vi" data-device="android-medium" data-theme="light">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=412">
  <title>${title}</title>
  <link rel="stylesheet" href="../../system/tokens.css">
  <link rel="stylesheet" href="../../system/base.css">
  <link rel="stylesheet" href="../../system/components.css">`;

/** Nhẹ: giống màn thật trong sample-project, khoảng 10 phần tử chữ. */
const lightFrame = () => `${head('BENCH-LIGHT')}
</head>
<body>
  <main class="frame" data-node="S91" data-role="Frame">
    <header class="c-top-bar" data-node="S91.topBar"><span class="t-title-sm" data-node="S91.title">Làm bài thi</span><span class="t-label-mono" data-node="S91.timer">12:30</span></header>
    <section class="scroll" data-node="S91.body"><div class="c-page" data-node="S91.content">
      <h1 class="t-title-sm" data-node="S91.question">Khi gặp biển báo “Dừng lại”, người lái xe phải làm gì?</h1>
      <button class="c-option" data-node="S91.a"><span class="t-body" data-node="S91.aText">Giảm tốc độ rồi đi tiếp</span></button>
      <button class="c-option" data-node="S91.b"><span class="t-body" data-node="S91.bText">Dừng hẳn trước vạch dừng, quan sát rồi mới đi</span></button>
      <button class="c-option" data-node="S91.c"><span class="t-body" data-node="S91.cText">Bấm còi rồi đi tiếp</span></button>
    </div></section>
    <footer class="c-bottom-actions" data-node="S91.actions"><button class="c-button c-button--primary t-title-sm" data-node="S91.next">Xem kết quả</button></footer>
  </main>
</body>
</html>
`;

const VIETNAMESE = [
  'Người lái xe phải giảm tốc độ khi đến gần nơi giao nhau',
  'Quyền ưu tiên thuộc về xe đi trên đường chính',
  'Khoảng cách an toàn giữa hai xe phụ thuộc vào tốc độ',
  'Nghiêm cấm điều khiển xe khi trong máu có nồng độ cồn',
  'Biển báo hiệu lệnh đặt ở những nơi cần thiết',
  'Thứ tự ưu tiên: xe cứu hoả, xe quân sự, xe cứu thương',
  'Đèn vàng nhấp nháy: được đi nhưng phải quan sát, nhường đường',
  'Học viên hoàn thành ≥ 90% bài sa hình sẽ được xếp lịch thi thử',
];

/** Nhiều chữ tiếng Việt: 240 phần tử lá có dấu, nhiều cỡ chữ. */
const textFrame = () => {
  const rows = Array.from({ length: 80 }, (_, index) => {
    const text = (n) => VIETNAMESE[(index + n) % VIETNAMESE.length];
    return `      <div class="c-list-row" data-node="S92.r${index}"><span class="t-title-sm" data-node="S92.r${index}a">${index + 1}. ${text(0)}</span><span class="t-body" data-node="S92.r${index}b">${text(1)}</span><span class="t-caption" data-node="S92.r${index}c">${text(2)}</span></div>`;
  }).join('\n');
  return `${head('BENCH-TEXT')}
  <style>.frame .scroll { height: auto; overflow: visible; }</style>
</head>
<body>
  <main class="frame" data-node="S92" data-role="Frame"><section class="scroll" data-node="S92.body"><div class="c-page" data-node="S92.content">
${rows}
  </div></section></main>
</body>
</html>
`;
};

/** Nặng ảnh: 8 ảnh PNG 900×900 (img và nền CSS), chữ nằm trên ảnh nên luật tương phản phải chụp ảnh ẩn chữ. */
const IMAGE_COUNT = 8;
const imageFrame = () => {
  const cards = Array.from({ length: IMAGE_COUNT }, (_, index) => {
    const src = `../../assets/bench-${index}.png`;
    const media = index % 2 === 0 ? `<img src="${src}" alt="" style="display:block;width:100%;height:160px;object-fit:cover">` : `<div style="height:160px;background:url(${src}) center/cover"></div>`;
    return `      <article data-node="S93.card${index}" style="position:relative;margin-bottom:8px">${media}<h2 class="t-title-sm" data-node="S93.card${index}Title" style="position:absolute;left:12px;bottom:36px;color:#fff;margin:0">Bài ${index + 1}: Biển báo cấm và hiệu lệnh</h2><p class="t-caption" data-node="S93.card${index}Text" style="position:absolute;left:12px;bottom:12px;color:#fff;margin:0">Nhấn để xem chi tiết</p></article>`;
  }).join('\n');
  return `${head('BENCH-IMAGE')}
  <style>.frame .scroll { height: auto; overflow: visible; }</style>
</head>
<body>
  <main class="frame" data-node="S93" data-role="Frame"><section class="scroll" data-node="S93.body"><div class="c-page" data-node="S93.content">
${cards}
  </div></section></main>
</body>
</html>
`;
};

/** PNG gradient cộng nhiễu: nén kém, giống ảnh chụp thật về kích thước file. */
const noisePng = (seed) => {
  const png = new PNG({ width: 900, height: 900 });
  let state = seed * 2654435761 + 1;
  for (let i = 0; i < png.data.length; i += 4) {
    state = (state * 1664525 + 1013904223) >>> 0;
    const pixel = i / 4;
    const base = ((pixel % 900) + Math.floor(pixel / 900) + seed * 40) % 256;
    png.data[i] = (base + (state >>> 24)) & 255;
    png.data[i + 1] = (base * 2 + ((state >>> 16) & 63)) & 255;
    png.data[i + 2] = (255 - base + ((state >>> 8) & 63)) & 255;
    png.data[i + 3] = 255;
  }
  return PNG.sync.write(png);
};

async function buildProject() {
  const dir = await mkdtemp(join(tmpdir(), 'bench-checks-'));
  const projectDir = join(dir, 'project');
  await cp(join(repoRoot, 'fixtures', 'sample-project'), projectDir, { recursive: true });
  const frames = [
    { name: 'nhẹ', code: 'S91', html: lightFrame() },
    { name: 'nhiều chữ tiếng Việt', code: 'S92', html: textFrame() },
    { name: 'nặng ảnh', code: 'S93', html: imageFrame() },
  ];
  for (const frame of frames) {
    const screenDir = join(projectDir, 'screens', frame.code);
    await mkdir(screenDir, { recursive: true });
    frame.file = join(screenDir, 'index.html');
    await writeFile(frame.file, frame.html);
  }
  for (let index = 0; index < IMAGE_COUNT; index += 1) await writeFile(join(projectDir, 'assets', `bench-${index}.png`), noisePng(index + 1));
  return { dir, projectDir, frames };
}

// --- Các bước đo -----------------------------------------------------------------------------------------------

const HIDE_TEXT_CSS = '*,*::before,*::after{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;caret-color:transparent!important;text-decoration-color:transparent!important}';
const FREEZE_CSS = '*,*::before,*::after{transition:none!important;animation:none!important}';

/** Mở một job: context + page + goto + chờ runtime báo sẵn sàng (cùng cách `ChromiumPool`). */
async function openJob(browser, projectDir, frame, theme) {
  const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: DEVICE_SCALE_FACTOR, colorScheme: theme, serviceWorkers: 'block' });
  const root = resolve(projectDir);
  const frameUrl = pathToFileURL(frame.file).href;
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.protocol !== 'file:') return route.abort('blockedbyclient');
    if (url.pathname === RUNTIME_ROUTE) return route.fulfill({ contentType: 'text/javascript', body: await readFile(runtimeFile) });
    if (url.href === frameUrl && route.request().resourceType() === 'document') {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: injectRuntime(await readFile(frame.file, 'utf8'), frame.code) });
    }
    return (fileURLToPath(url) + sep).startsWith(root + sep) ? route.continue() : route.abort('blockedbyclient');
  });
  const page = await context.newPage();
  await page.goto(frameUrl, { waitUntil: 'load', timeout: 10_000 });
  await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
  await page.evaluate(() => window.__studio.whenReady());
  return { context, page };
}

/** Đánh dấu phần tử lá có chữ trực tiếp rồi gọi CDP `CSS.getPlatformFontsForNode` trên từng phần tử. */
async function measureFonts(page) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const [markMs, marked] = await timed(() =>
      page.evaluate(() => {
        let count = 0;
        for (const element of document.body.querySelectorAll('*')) {
          const direct = [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim() !== '');
          if (direct) {
            element.setAttribute('data-bench-leaf', '');
            count += 1;
          }
        }
        return count;
      }),
    );
    const [enableMs] = await timed(async () => {
      await cdp.send('DOM.enable');
      await cdp.send('CSS.enable');
    });
    const [queryMs, nodeIds] = await timed(async () => {
      const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
      return (await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: '[data-bench-leaf]' })).nodeIds;
    });
    const calls = [];
    let glyphs = 0;
    const [sequentialMs] = await timed(async () => {
      for (const nodeId of nodeIds) {
        const [callMs, { fonts }] = await timed(() => cdp.send('CSS.getPlatformFontsForNode', { nodeId }));
        calls.push(callMs);
        for (const font of fonts) glyphs += font.glyphCount;
      }
    });
    if (glyphs === 0) throw new Error('CSS.getPlatformFontsForNode không trả glyph nào: số đo không có nghĩa');
    const [parallelMs] = await timed(() => Promise.all(nodeIds.map((nodeId) => cdp.send('CSS.getPlatformFontsForNode', { nodeId }))));
    return { nodes: marked, markMs, enableMs, queryMs, sequentialMs, parallelMs, callMs: calls, stepMs: markMs + enableMs + queryMs + sequentialMs };
  } finally {
    await cdp.detach().catch(() => undefined);
  }
}

/** Ảnh ẩn chữ: chèn style ẩn chữ, chụp full-frame, đọc bằng pngjs rồi lấy min/max độ sáng trong hộp của mọi phần tử chữ. */
async function measureHiddenText(page) {
  const boxes = await page.evaluate(() =>
    [...document.body.querySelectorAll('*')]
      .filter((element) => [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim() !== ''))
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      }),
  );
  const [styleMs, handle] = await timed(() => page.addStyleTag({ content: HIDE_TEXT_CSS }));
  const [shotMs, buffer] = await timed(() => page.screenshot({ type: 'png', animations: 'disabled', caret: 'hide', fullPage: true }));
  await handle.evaluate((element) => element.remove());
  const [decodeMs, png] = await timed(async () => PNG.sync.read(buffer));
  const [scanMs, scanned] = await timed(async () => {
    let minLuma = 255;
    let pixels = 0;
    for (const box of boxes) {
      const x0 = Math.max(0, Math.ceil(box.x * DEVICE_SCALE_FACTOR) + 2);
      const y0 = Math.max(0, Math.ceil(box.y * DEVICE_SCALE_FACTOR) + 2);
      const x1 = Math.min(png.width, Math.floor((box.x + box.width) * DEVICE_SCALE_FACTOR) - 2);
      const y1 = Math.min(png.height, Math.floor((box.y + box.height) * DEVICE_SCALE_FACTOR) - 2);
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          const offset = (y * png.width + x) * 4;
          const luma = 0.2126 * png.data[offset] + 0.7152 * png.data[offset + 1] + 0.0722 * png.data[offset + 2];
          if (luma < minLuma) minLuma = luma;
          pixels += 1;
        }
      }
    }
    return { minLuma, pixels };
  });
  return { boxes: boxes.length, pixels: scanned.pixels, styleMs, shotMs, decodeMs, scanMs, stepMs: styleMs + shotMs + decodeMs + scanMs, imageBytes: buffer.length };
}

/** Đổi theme trên cùng page: ép transition/animation none, đổi `data-theme`, chờ double rAF. */
async function measureThemeSwitch(page, theme) {
  const [ms] = await timed(async () => {
    await page.addStyleTag({ content: FREEZE_CSS });
    await page.evaluate(
      (value) =>
        new Promise((done) => {
          document.documentElement.setAttribute('data-theme', value);
          requestAnimationFrame(() => requestAnimationFrame(() => done()));
        }),
      theme,
    );
  });
  return ms;
}

/** Job đầy đủ của theme đầu: mở page, kiểm font, chụp ảnh thường, chụp ảnh ẩn chữ. */
async function runFirstJob(browser, projectDir, frame) {
  const [totalMs, steps] = await timed(async () => {
    const [openMs, job] = await timed(() => openJob(browser, projectDir, frame, THEMES[0]));
    try {
      const fonts = await measureFonts(job.page);
      const [screenshotMs] = await timed(() => job.page.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' }));
      const hidden = await measureHiddenText(job.page);
      // Đo đổi theme trên cùng page (phương án research), để so với việc mở job thứ hai.
      const themeSwitchMs = await measureThemeSwitch(job.page, THEMES[1]);
      const [switchedShotMs] = await timed(() => job.page.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' }));
      const switchedHidden = await measureHiddenText(job.page);
      return { openMs, fonts, screenshotMs, hidden, themeSwitchMs, switchedShotMs, switchedHiddenMs: switchedHidden.stepMs };
    } finally {
      await job.context.close();
    }
  });
  return { totalMs, ...steps };
}

/** Job của theme thứ hai theo kiến trúc hiện tại: context mới, chụp ảnh thường và ảnh ẩn chữ (chỉ luật màu, không kiểm font). */
async function runSecondJob(browser, projectDir, frame) {
  const [totalMs, steps] = await timed(async () => {
    const [openMs, job] = await timed(() => openJob(browser, projectDir, frame, THEMES[1]));
    try {
      const [screenshotMs] = await timed(() => job.page.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' }));
      const hidden = await measureHiddenText(job.page);
      return { openMs, screenshotMs, hiddenMs: hidden.stepMs };
    } finally {
      await job.context.close();
    }
  });
  return { totalMs, ...steps };
}

const series = {
  open: (r) => r.first.openMs,
  fonts: (r) => r.first.fonts.stepMs,
  'fonts: gọi tuần tự (không gồm đánh dấu và truy vấn node)': (r) => r.first.fonts.sequentialMs,
  'fonts: gọi song song': (r) => r.first.fonts.parallelMs,
  'ảnh ẩn chữ (chụp + giải mã + quét)': (r) => r.first.hidden.stepMs,
  '  chụp ảnh ẩn chữ': (r) => r.first.hidden.shotMs,
  '  giải mã pngjs': (r) => r.first.hidden.decodeMs,
  '  quét pixel': (r) => r.first.hidden.scanMs,
  'đổi theme cùng page (data-theme + double rAF)': (r) => r.first.themeSwitchMs,
  'theme thứ hai cùng page: ảnh thường + ảnh ẩn chữ': (r) => r.first.switchedShotMs + r.first.switchedHiddenMs,
  'theme thứ hai theo kiến trúc hiện tại (job mới)': (r) => r.second.totalMs,
  'job theme đầu (mở + font + ảnh thường + ảnh ẩn chữ)': (r) => r.first.openMs + r.first.fonts.stepMs + r.first.screenshotMs + r.first.hidden.stepMs,
  'cặp 2 theme chạy song song (wall-clock)': (r) => r.pairMs,
  'tổng 2 job cộng dồn (chạy nối tiếp)': (r) => r.first.openMs + r.first.fonts.stepMs + r.first.screenshotMs + r.first.hidden.stepMs + r.second.totalMs,
  'ChromiumPool.render hiện tại (1 job, không kiểm)': (r) => r.poolMs,
};

async function main() {
  const { dir, projectDir, frames } = await buildProject();
  const browser = await chromium.launch({ headless: true });
  const pool = new ChromiumPool();
  await pool.start();
  const results = [];
  try {
    for (const frame of frames) {
      const runs = [];
      for (let run = 0; run < RUNS + WARMUP; run += 1) {
        const first = await runFirstJob(browser, projectDir, frame);
        const second = await runSecondJob(browser, projectDir, frame);
        const [pairMs] = await timed(() =>
          Promise.all([
            (async () => {
              const job = await openJob(browser, projectDir, frame, THEMES[0]);
              try {
                await measureFonts(job.page);
                await job.page.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' });
                await measureHiddenText(job.page);
              } finally {
                await job.context.close();
              }
            })(),
            runSecondJob(browser, projectDir, frame),
          ]),
        );
        const [poolMs] = await timed(() =>
          pool.render({ frame: frame.code, version: 'a'.repeat(12), theme: THEMES[0], device: 'android-medium', width: WIDTH, height: HEIGHT, file: frame.file, projectDir }),
        );
        if (run >= WARMUP) runs.push({ first, second, pairMs, poolMs });
      }
      const sample = runs[0];
      const stats = Object.fromEntries(
        Object.entries(series).map(([label, pick]) => {
          const values = runs.map(pick);
          return [label, { p50: percentile(values, 50), p95: percentile(values, 95), max: Math.max(...values) }];
        }),
      );
      const callMs = runs.flatMap((r) => r.first.fonts.callMs);
      results.push({
        frame: frame.name,
        runs: runs.length,
        textNodes: sample.first.fonts.nodes,
        hiddenTextBoxes: sample.first.hidden.boxes,
        scannedPixels: sample.first.hidden.pixels,
        imageBytes: sample.first.hidden.imageBytes,
        getPlatformFontsForNodeCallP95: percentile(callMs, 95),
        stats,
      });
    }
  } finally {
    await pool.close();
    await browser.close();
    await rm(dir, { recursive: true, force: true });
  }

  const f = (value) => value.toFixed(0).padStart(6);
  const verdicts = [];
  for (const result of results) {
    console.log(`\n## Frame ${result.frame} — ${result.runs} lần, ${result.textNodes} phần tử chữ, ảnh ẩn chữ ${(result.imageBytes / 1024).toFixed(0)} KB, ${result.scannedPixels} điểm ảnh quét`);
    console.log(`getPlatformFontsForNode, p95 một lệnh gọi: ${result.getPlatformFontsForNodeCallP95.toFixed(1)} ms`);
    console.log('| Bước | p50 ms | p95 ms | max ms |\n|---|---:|---:|---:|');
    for (const [label, stat] of Object.entries(result.stats)) console.log(`| ${label} | ${f(stat.p50)} | ${f(stat.p95)} | ${f(stat.max)} |`);
    const total = result.stats['cặp 2 theme chạy song song (wall-clock)'].p95;
    const fonts = result.stats.fonts.p95;
    verdicts.push({ frame: result.frame, totalP95: total, fontsP95: fonts, overTotal: total > TOTAL_BUDGET_MS, overFonts: fonts > FONTS_BUDGET_MS });
  }
  console.log('\n## Kết luận');
  for (const v of verdicts) {
    console.log(`- ${v.frame}: cặp 2 theme p95 ${v.totalP95.toFixed(0)} ms ${v.overTotal ? '> 3000 ms (VƯỢT)' : '≤ 3000 ms'}; getPlatformFontsForNode (cả bước) p95 ${v.fontsP95.toFixed(0)} ms ${v.overFonts ? '> 500 ms (VƯỢT)' : '≤ 500 ms'}`);
  }
  if (JSON_OUT) await writeFile(JSON_OUT, `${JSON.stringify({ results, verdicts }, null, 2)}\n`);
}

await main();
