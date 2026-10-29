import { resolve } from 'node:path';

export const REPO = resolve(import.meta.dirname, '../..');
/** Cổng riêng cho e2e, để không đụng Studio dev đang chạy ở 4317/4318/5173. */
export const API_PORT = 4417;
export const FRAME_PORT = 4418;
export const WEB_PORT = 5273;
export const E2E_HOME = resolve(REPO, '.e2e-home');
export const SAMPLE = resolve(REPO, 'fixtures/sample-project');
export const WS = 'starnest';
export const PROJECT = 'hoc-lai-o-to';
