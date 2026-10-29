/** Cổng frame origin (docs/04 mục 4). Dev trỏ sang server khác bằng `VITE_FRAME_PORT`. */
export const FRAME_PORT = import.meta.env.VITE_FRAME_PORT ?? '4318';

export const frameOrigin = (): string => `http://${location.hostname}:${FRAME_PORT}`;

/** URL iframe của frame: theme app và phiên bản (đổi phiên bản thì iframe nạp lại). */
export const frameUrl = (origin: string, workspace: string, project: string, file: string, theme: string, version: string | null): string =>
  `${origin}/${[workspace, project, ...file.split('/')].map(encodeURIComponent).join('/')}?theme=${theme}${version ? `&v=${version}` : ''}`;
