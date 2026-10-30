// Sinh project hiệu năng 60 frame (40 màn + 20 trạng thái) vào một thư mục đích.
// Dùng: node scripts/gen-perf-project.mjs [thư-mục-đích]   (mặc định fixtures/perf-project, đã gitignore)
import { mkdir, readFile, readdir, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { newProject, writeFileAtomic, writeJsonAtomic, writeProjectScaffold } from '@studio/core';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCREENS = 40;
const STATES = 20;
const SECTIONS = ['onboarding', 'theory', 'practical', 'signs', 'profile'].map((id) => ({ id, name: id[0].toUpperCase() + id.slice(1) }));
const NOW = new Date('2026-10-29T09:00:00+07:00');

const pad = (n) => String(n).padStart(2, '0');

function frameHtml(code, title, rows) {
  const list = rows
    .map((row, index) => `        <button class="c-list-row" data-node="${code}.row${index + 1}" data-role="ListRow/Topic" data-nav="${row.nav}"><span class="t-title-sm" data-node="${code}.row${index + 1}Name">${row.name}</span><span class="t-caption c-muted" data-node="${code}.row${index + 1}Count">${row.count}</span></button>`)
    .join('\n');
  return `<!doctype html>
<html lang="vi" data-device="android-medium" data-theme="light">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=412">
  <title>${title}</title>
  <link rel="stylesheet" href="../../system/tokens.css">
  <link rel="stylesheet" href="../../system/base.css">
  <link rel="stylesheet" href="../../system/components.css">
</head>
<body>
  <main class="frame" data-node="${code}" data-role="Frame">
    <div class="c-status-bar" data-node="${code}.statusBar" data-role="System/StatusBar"></div>

    <header class="c-top-bar" data-node="${code}.topBar" data-role="TopBar">
      <span class="t-title-sm" data-node="${code}.title">${title}</span>
    </header>

    <section class="scroll" data-node="${code}.body">
      <div class="c-page" data-node="${code}.content">
        <h1 class="t-title-lg" data-node="${code}.heading">${title}</h1>
${list}
      </div>
    </section>

    <footer class="c-bottom-actions" data-node="${code}.actions">
      <button class="c-button c-button--primary t-title-sm" data-node="${code}.next" data-role="Button/Primary" data-nav="${rows[0].nav}">Tiếp tục</button>
    </footer>

    <div class="c-gesture-bar" data-node="${code}.gestureBar" data-role="System/GestureBar"></div>
  </main>
</body>
</html>
`;
}

/** Thư mục đích phải trống, không có thì tạo; có project perf-project cũ thì dọn để sinh lại. Còn lại từ chối, tránh xoá nhầm. */
async function prepare(dest) {
  const entries = await readdir(dest).catch((error) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  if (entries.length > 0) {
    const previous = await readFile(join(dest, 'project.json'), 'utf8').then(JSON.parse, () => undefined);
    if (previous?.slug !== 'perf-project') throw new Error(`${dest} không trống và không phải project perf-project, không ghi đè`);
    await rm(dest, { recursive: true, force: true });
  }
  await mkdir(dest, { recursive: true });
}

/** Trả về số frame đã sinh. */
export async function generatePerfProject(dest) {
  dest = resolve(dest);
  await prepare(dest);

  const project = newProject({ workspace: 'perf', name: 'Perf Project', slug: 'perf-project', sections: SECTIONS, coverFrame: 'S01', now: NOW });
  await writeProjectScaffold(dest, project);
  await mkdir(join(dest, 'screens'), { recursive: true });
  await writeFileAtomic(join(dest, 'system', 'components.css'), await readFile(join(repoRoot, 'fixtures/sample-project/system/components.css'), 'utf8'));

  let frames = 0;
  const at = NOW.toISOString();
  for (let n = 1; n <= SCREENS; n++) {
    const code = `S${pad(n)}`;
    const next = `S${pad((n % SCREENS) + 1)}`;
    const states = n <= STATES ? [{ id: 'loi', name: 'Lỗi tải', file: 'loi.html' }] : [];
    const rows = Array.from({ length: 6 }, (_, index) => ({ nav: next, name: `Mục ${index + 1} của màn ${n}`, count: `${(index + 1) * 10} câu` }));
    const screenDir = join(dest, 'screens', code);
    await mkdir(screenDir, { recursive: true });
    await writeFileAtomic(join(screenDir, 'index.html'), frameHtml(code, `${code} · Màn ${n}`, rows));
    frames++;
    if (states.length > 0) {
      await writeFileAtomic(join(screenDir, 'loi.html'), frameHtml(code, `${code}@loi · Màn ${n} · Lỗi tải`, rows.slice(0, 1)));
      frames++;
    }
    await writeJsonAtomic(join(screenDir, 'screen.json'), {
      schemaVersion: 1,
      code,
      name: `Màn ${n}`,
      section: SECTIONS[Math.floor((n - 1) / (SCREENS / SECTIONS.length))].id,
      device: 'android-medium',
      status: 'draft',
      order: n * 10,
      states,
      viewport: { scroll: false },
      waivers: [],
      updatedAt: at,
    });
  }
  return frames;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dest = process.argv[2] ?? join(repoRoot, 'fixtures/perf-project');
  const frames = await generatePerfProject(dest);
  console.log(`Đã sinh ${frames} frame vào ${resolve(dest)}`);
}
