# DH-DESIGN-STUDIO

Monorepo npm workspaces, ESM toàn repo (`"type": "module"`, `moduleResolution: nodenext`). Tài liệu thiết kế nằm ở [`docs/`](docs/README.md); cấu trúc repo ở `docs/04-architecture.md` mục 2.

## Yêu cầu

- Node >= 22, npm 11.

## Cài đặt

```sh
npm install
npx playwright install chromium webkit
```

Bước thứ hai tải Chromium (e2e, renderer) và WebKit (test cử chỉ Safari bằng sự kiện tổng hợp) cho Playwright. Cần chạy một lần trên mỗi máy trước `npm run test:e2e`. Đo hiệu năng đúng như research cần thêm Google Chrome cài sẵn (xem bên dưới).

## Lệnh

| Lệnh | Việc |
|---|---|
| `npm run lint` | ESLint toàn repo |
| `npm run typecheck` | `tsc -b` trên mọi package và app (project references) |
| `npm test` | Vitest (unit và integration), đọc `vitest.config.ts` |
| `npm run test:e2e` | Playwright Test (Chromium, và WebKit cho cử chỉ Safari), thư mục `e2e/`. Tự mở server Studio (4417/4418, STUDIO_HOME tạm `.e2e-home`) và Vite (5273) |
| `npm run dev` | Chạy dev server của `apps/web` (Vite, 5173); chuyển `/api`, `/ws`, `/snapshots` tới server ở 4317. Chạy kèm `npm run dev:server` ở terminal khác |
| `npm run dev:server` | Chạy server NestJS (4317 và 4318) ở chế độ watch, tự build trước |
| `npm run prepare:dist` | `tsc -b` rồi build `packages/frame-runtime/dist/runtime.js`; `test`, `test:e2e` và `dev:server` tự chạy bước này |
| `npm run build` | `tsc -b`, rồi build các workspace có script `build` |
| `npm run tokens:build -w @studio/web` | Sinh lại `apps/web/src/styles/tokens.css` từ `studio-tokens.json` (spec token của mockup); Vitest kiểm hai file khớp nhau |
| `npm run schema:export` | Xuất JSON Schema từ `packages/contract` |
| `npm run fixtures:perf` | Sinh `fixtures/perf-project` (60 frame, không commit) |

Đo hiệu năng canvas bằng Chrome có giao diện (delta rAF, màn 100 Hz trở lên cho số liệu thật): `PERF_CHROME=1 npx playwright test e2e/e4-perf.spec.ts`. Mặc định test hiệu năng chạy Chromium headless.

Kiểm nhanh sau khi cài: `npm run lint && npm run typecheck && npm test && npm run test:e2e`. `npm test` và `npm run test:e2e` tự build `dist` (kể cả `runtime.js`) trước khi chạy, nên không cần `npm run build` riêng.

## Cấu trúc

```
apps/web, apps/server
packages/contract, tokens, renderer, checks, frame-runtime, cli, ui, core
fixtures/
docs/
e2e/
```
