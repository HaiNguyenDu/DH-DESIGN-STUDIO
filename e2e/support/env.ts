import { resolve } from 'node:path';

export const REPO = resolve(import.meta.dirname, '../..');
/** Cổng riêng cho e2e, để không đụng Studio dev đang chạy ở 4317/4318/5173. */
export const API_PORT = 4417;
export const FRAME_PORT = 4418;
export const WEB_PORT = 5273;
/** Cổng hai listener LAN của stack chính (E12): nghe trên IP LAN, lấy từ STUDIO_LAN_HOST hoặc IP có sẵn trên máy. */
export const LAN_PORT = 4419;
export const LAN_FRAME_PORT = 4420;
export const E2E_HOME = resolve(REPO, '.e2e-home');
export const SAMPLE = resolve(REPO, 'fixtures/sample-project');
export const WS = 'starnest';
export const PROJECT = 'hoc-lai-o-to';
