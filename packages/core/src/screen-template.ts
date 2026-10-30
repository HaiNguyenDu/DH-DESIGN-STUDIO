import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { ProjectSchema, ScreenSchema, type Project, type Screen } from '@studio/contract';
import { writeFileAtomic, writeJsonAtomic } from './atomic-write.js';
import { StudioError } from './errors.js';
import { createDirectoryStaged } from './staged-directory.js';
import { DEVICES } from './templates/base-css.js';

export interface CreateScreenInput {
  projectDir: string;
  /** `S07`. */
  code: string;
  name: string;
  /** Mặc định là section đầu của project. */
  section?: string;
  /** Mặc định là `defaultDevice` của project. */
  device?: Screen['device'];
  states?: { id: string; name: string }[];
  now?: Date;
}

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const readJson = async (file: string) => JSON.parse(await readFile(file, 'utf8')) as unknown;
const exists = (path: string) => stat(path).then(() => true, () => false);

interface PageInput {
  title: string;
  code: string;
  device: Screen['device'];
  lang: string;
  stylesheets: string[];
}

/** File HTML theo khung ở docs/03 mục 6.1: head, `main.frame` gốc `data-node`, status bar, vùng `.scroll` và thanh đáy theo thiết bị. */
const framePage = ({ title, code, device, lang, stylesheets }: PageInput): string => {
  const bottom = device.startsWith('ios') ? { cls: 'c-home-indicator', node: 'homeIndicator', role: 'System/HomeIndicator' } : { cls: 'c-gesture-bar', node: 'gestureBar', role: 'System/GestureBar' };
  return `<!doctype html>
<html lang="${lang}" data-device="${device}" data-theme="light">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=${DEVICES[device].width}">
  <title>${escapeHtml(title)}</title>
${stylesheets.map((href) => `  <link rel="stylesheet" href="${href}">`).join('\n')}
</head>
<body>
  <main class="frame" data-node="${code}" data-role="Frame">
    <div class="c-status-bar" data-node="${code}.statusBar" data-role="System/StatusBar"></div>

    <section class="scroll" data-node="${code}.body">
    </section>

    <div class="${bottom.cls}" data-node="${code}.${bottom.node}" data-role="${bottom.role}"></div>
  </main>
</body>
</html>
`;
};

/**
 * Tạo `screens/<code>/` gồm `screen.json` (draft, không miễn trừ), `index.html`, `screen.css` và một file HTML cho mỗi trạng thái.
 * Section phải có trong project.json (không thì `INVALID_NAME`); thư mục đã có thì `SCREEN_EXISTS`. `components.css` chỉ được link khi project có file đó.
 */
export async function createScreen(input: CreateScreenInput): Promise<Screen> {
  const { projectDir, code } = input;
  const project: Project = ProjectSchema.parse(await readJson(join(projectDir, 'project.json')));
  const section = input.section ?? project.sections[0]?.id;
  if (!section) throw new StudioError('INVALID_NAME', 'Project chưa có section nào: truyền --section');
  if (!project.sections.some((candidate) => candidate.id === section)) {
    throw new StudioError('INVALID_NAME', `Project không có section "${section}", chọn trong: ${project.sections.map((candidate) => candidate.id).join(', ')}`);
  }
  const device = input.device ?? project.defaultDevice;
  const states = input.states ?? [];
  const now = input.now ?? new Date();
  const name = input.name.trim();

  const screen = ScreenSchema.parse({
    schemaVersion: 1,
    code,
    name,
    section,
    device,
    status: 'draft',
    states: states.map((state) => ({ id: state.id, name: state.name.trim(), file: `${state.id}.html` })),
    viewport: { scroll: false },
    waivers: [],
    updatedAt: now.toISOString(),
  });

  const stylesheets = ['../../system/tokens.css', '../../system/base.css'];
  if (await exists(join(projectDir, 'system', 'components.css'))) stylesheets.push('../../system/components.css');
  stylesheets.push('screen.css');
  const page = (title: string) => framePage({ title, code, device, lang: project.contentLanguage, stylesheets });

  await createDirectoryStaged(
    join(projectDir, 'screens', code),
    async (staging) => {
      await writeFileAtomic(join(staging, 'index.html'), page(`${code} · ${name}`));
      for (const state of screen.states) await writeFileAtomic(join(staging, state.file), page(`${code}@${state.id} · ${name} · ${state.name}`));
      await writeFileAtomic(join(staging, 'screen.css'), '');
      await writeJsonAtomic(join(staging, 'screen.json'), screen);
    },
    () => new StudioError('SCREEN_EXISTS', `Màn "${code}" đã tồn tại trong project`),
  );
  return screen;
}
