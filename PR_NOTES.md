# PR_NOTES · Nền móng mốc 1 (không phụ thuộc giao diện)

File này không thuộc sản phẩm; xoá hoặc không commit khi đẩy PR. Theo quy ước đổi tiền đề ở `docs/06-delivery-plan.md` mục 3.

## 1. Chỗ trong docs dựa trên tiền đề cũ

Tiền đề đã đổi: server là NestJS 12 trên platform-fastify (không còn Fastify thuần + `ws`), có `packages/core`, ESM toàn repo, token là resolver nhiều file (không còn một `tokens.json` chứa cả hai theme), mã nằm ở repo `DH-Design-Studio`, bốn câu hỏi mở đã chốt.

### Đã sửa trong PR này

| Chỗ | Tiền đề cũ | Sửa thành | Lý do |
|---|---|---|---|
| `docs/README.md` D3 | Server Fastify | NestJS 12 trên platform-fastify, hai app một tiến trình, `packages/core`, `WsAdapter` `{event,data}`, zod qua `StandardSchemaValidationPipe`, ESM | Khớp code và research NestJS |
| `docs/README.md` D6 | Mã ở `~/Hai/design-studio` | Repo `DH-Design-Studio` | Đường dẫn cũ không tồn tại |
| `docs/README.md` câu hỏi mở | 4 câu còn mở | Đánh dấu đã chốt: tự tạo workspace, có LAN, có dark mode, chạy pilot luôn | Chủ sản phẩm đã trả lời |
| `docs/04` mục 1 | Sơ đồ server "Node", index/watcher/renderer nằm trong server; CLI "gọi renderer" | Sơ đồ NestJS + `packages/core` dùng chung | Core tạo ngoài Nest để CLI dùng khi server tắt |
| `docs/04` mục 2 | Đường dẫn repo cũ; `Fastify + ws + chokidar`; không có `core`; chokidar 4, commander chưa ghi bản, không có dòng build | Đường dẫn mới, thêm `packages/core`, bảng thư viện (Nest 12.3, WsAdapter, zod 4 pipe, `@fastify/static`, chokidar 5, TypeScript 6, ESLint 10, Vite 8, commander 15) và công cụ build (`tsc -b`, `nest start -b swc`, esbuild) | Khớp phiên bản thực dùng |
| `docs/04` mục 5 | Không nói khung Nest, WS, validation; ảnh và kết quả kiểm theo phiên bản, không theo theme | Thêm đoạn mở đầu mục 5; chokidar nằm trong core; đường dẫn `.studio/snapshots/<frame>/<version>/<theme>@…` và `checks/<frame>/<version>/<theme>.json`; `?theme=` cho `checks` và `snapshots`; `viewport.visible { frames, project?, theme? }`; `frame.error`; dạng `{event,data}` | Project có 2 theme thì mỗi frame có 2 ảnh và 2 kết quả kiểm |
| `docs/06` mục 5 | `~/Hai/design-studio/docs` | `docs/ của repo DH-Design-Studio` | Như D6 |
| `docs/03` mục 1 | Một `tokens/tokens.json`; `system/tokens.css` sinh từ file đó | `tokens/tokens.resolver.json`, `tokens.json`, `themes/{light,dark}.tokens.json`; thêm `system/tokens.contrast.json`; "Studio không ghi mọi file trong `tokens/`" | Resolver là cách theme duy nhất của DTCG 2025.10 |
| `docs/03` mục 7 | Một file chứa token, theme "dùng tính năng theming" | Bảng 4 file, tập con chặt v1, ví dụ resolver/theme/base, cách build ra `:root[data-theme]`, contrast theo từng theme, ghi chú Figma free | Khớp `packages/contract` và `packages/tokens` |
| `docs/04` mục 10, dòng **E2E** | "gesture bằng `page.mouse.wheel` có `ctrlKey`, chụm Safari bằng WebKit project" | Chromium: `mouse.wheel` + `Control` cho logic camera, CDP `Input.synthesizePinchGesture` nguồn chuột (kiểm `visualViewport.scale` giữ 1) cho việc chặn zoom trang. WebKit Playwright chỉ có `GestureEvent` nên test bằng sự kiện tổng hợp; Safari thật dùng checklist tay | Đã chạy spike (mục 8): `mouse.wheel` chỉ kiểm handler; CDP nguồn chuột kiểm được chặn zoom, nguồn touch thì không |
| `docs/04` mục 10, dòng **Hiệu năng** | "trace pan/zoom 10 s, khung hình > 16.7 ms < 5%" | Đo bằng delta rAF (`e2e/support/frame-timing.ts`), p95 ≤ 1,5 lần chu kỳ rảnh, rớt khung ≤ 5%; Chrome có giao diện bằng `PERF_CHROME=1`; không dùng LoAF vì chỉ báo khung > 50 ms | Research r2 và số đo ở mục 8 |

### Đề xuất sửa (chưa sửa vì ngoài danh sách được giao)

| Chỗ | Tiền đề cũ | Đề xuất | Lý do |
|---|---|---|---|
| `docs/06` mục 4 (rủi ro gesture) | "Test riêng project WebKit trong Playwright" | Thêm "và checklist tay trên Safari thật" | WebKit Playwright không sinh gesture |
| `docs/04` mục 6 | CLI "dùng thẳng `packages/contract`, `renderer`, `checks`" | Thay bằng `packages/core` (kèm `tokens`) | CLI thực tế gọi `@studio/core`; sơ đồ mục 1 đã đổi nên mục 6 đang lệch |
| `docs/04` mục 2 (bảng thư viện) | `ulid`, `sharp`, `pixelmatch`, `pngjs`, Zustand, Radix, cmdk, lucide, MCP chưa có trong repo; `ulid` | Giữ dòng nào làm ở mốc sau; bỏ `ulid` vì `packages/core` tự viết `newUlid` (Crockford base32) | Bảng nên phản ánh thư viện thực dùng, chưa dùng thì ghi "mốc sau" |
| `docs/04` mục 5.1 và 5.2 | `.studio/index.json`; ảnh 1× và 0.25× (WebP) | Ghi "chưa làm, mốc sau" | Hiện chỉ có ảnh 2× PNG, index chỉ ở bộ nhớ |
| `docs/04` mục 9 | LAN "mốc M4" | Thêm: cần PoC hai instance (4317, 4318) khi bật LAN; chủ sản phẩm đã chốt có LAN | Research NestJS; câu hỏi 2 đã chốt |
| `docs/06` mục 1 (bảng vai) | Platform: `apps/server`, watcher, renderer pool, `frame-runtime` | Thêm `packages/core` | Watcher và renderer pool nằm trong core |
| `docs/06` M3 và mục 2 M3 (`packages/tokens`) | "DTCG 2025.10 → CSS, contrast" | Thêm "resolver nhiều file, contrast theo từng theme" | Tiền đề token đổi |
| `docs/06` M4 (LAN) và mục 5 (dòng "Hỏi chủ sản phẩm 4 câu hỏi mở") | Còn hỏi chủ sản phẩm; LAN "nếu cần" | Bỏ dòng hỏi; LAN là bắt buộc ở M4 | Cả 4 câu đã chốt |
| `docs/06` M3 (Pilot) | "Pilot sau M3" | Làm rõ chạy pilot luôn nghĩa là bắt đầu ngay khi có đủ M1 hay vẫn sau M3 | "Chạy pilot luôn" mơ hồ về thời điểm; cần chủ sản phẩm xác nhận |
| `docs/README.md` D5 | "có theming" | "theme bằng Resolver Module" | Rõ nghĩa hơn |
| `docs/04` mục 10 dòng Contract | "migration giữa các `schemaVersion`" | Ghi "chưa có, chỉ có `schemaVersion` 1" | Chưa có migration nào |

## 2. Đối chiếu `docs/04` mục 5.3 (REST)

| Method và đường dẫn | Trạng thái |
|---|---|
| GET `/api/workspaces` | Đã làm |
| POST `/api/workspaces` | Đã làm |
| GET `/api/workspaces/:ws/projects` | Đã làm (tóm tắt có số màn, góp ý mở, lỗi chặn, cập nhật) |
| POST `/api/workspaces/:ws/projects` | Đã làm |
| PATCH `/api/projects/:ws/:p` | Đã làm (đổi tên, ảnh bìa, `status`) |
| GET `/api/projects/:ws/:p/canvas[?theme=]` | Đã làm |
| GET `/api/projects/:ws/:p/frames/:id/checks` | Đã làm, thêm `?theme=` |
| GET `/snapshots/:ws/:p/:frame/:version/:level` | Đã làm, thêm `?theme=`; chỉ có mức `2x` |
| POST `…/frames/:id/status` | Đã làm ở mốc 3 (mục 11) |
| POST `…/frames/:id/waivers` | Đã làm ở mốc 3 (mục 11) |
| GET/POST `…/comments` | Để sau (M2) |
| POST `…/comments/:id/messages` | Để sau (M2) |
| PATCH `…/comments/:id` | Để sau (M2) |
| GET `…/reviews` | Để sau (M4) |
| GET `…/compare` | Để sau (M4) |
| POST `…/exports/static` · `/figma-plan` | Để sau (M5, M6) |

## 3. Đối chiếu `docs/04` mục 5.4 (WebSocket)

| Sự kiện | Trạng thái |
|---|---|
| `project.created` | Đã làm (cả khi CLI tạo project) |
| `project.updated` | Đã làm |
| `project.error` | Đã làm (mang toàn bộ lỗi hiện tại; mảng rỗng là đã sửa hết) |
| `frame.changed { id, version }` | Đã làm, thêm `project` |
| `frame.snapshot { id, version, levels }` | Đã làm, thêm `project`, `theme`; `levels` hiện `["2x"]` |
| `frame.checks { id, version, counts }` | Đã làm, thêm `project`, `theme` |
| `server.busy { queue }` | Đã làm |
| Client → server `viewport.visible { frames }` | Đã làm, thêm `project?`, `theme?` |
| `comment.created`, `comment.updated` | Để sau (M2) |
| `review.updated` | Để sau (M4) |
| Kết nối lại lùi 0.5 s → 8 s, tải lại theo `sinceVersion` | Để sau (phía client và `sinceVersion` thuộc UI) |
| `frame.error` | **Không có trong docs**, thêm mới: frame render lỗi (treo, ném lỗi, thiếu file), chỉ ảnh hưởng frame đó |

## 4. Bản Nest thực dùng

NestJS **12.3.2** (`@nestjs/common`, `core`, `platform-fastify`, `platform-ws`, `websockets` đều `~12.3.2`), `@nestjs/cli` 12.0.11, `@nestjs/testing` 12.3.2; Fastify 5.12.7, `@fastify/static` 10.1.8, `ws` 8.22.0, `@swc/core` 1.16.20, TypeScript 6.0.3. WS trên Fastify 12 chạy tốt nên **không lùi về Nest 11.2** (điều kiện lùi trong research không xảy ra). Theo research: hai `NestFactory.create`, core đưa vào bằng `useValue`, `WsAdapter` mặc định chỉ ở 4317, `@fastify/static` với `serve: false` ở 4318, `tsc -b` cho packages, `nest start -b swc -w --type-check` khi dev, tự bắt tín hiệu thay vì `enableShutdownHooks`. Khác research: dùng hai pipe `StandardSchemaValidationPipe` có `exceptionFactory` riêng cho HTTP và WS (pipe toàn cục sẽ chạy cả trên WS), gắn bằng `@UsePipes`.

## 5. Theme mặc định khi thiếu thông tin theme

- `GET …/canvas`, `GET …/frames/:id/checks` và `GET /snapshots/…` cùng một luật: theme theo `?theme=` nếu có (phải thuộc `project.themes`, sai thì 400), không có thì theme đầu tiên của `project.themes`. Canvas và checks vì vậy luôn trùng nhau, không phụ thuộc client đang xem theme nào. Danh sách project (`summary.blockingErrors`) ở mốc 1 đếm theo theme đầu; **mốc 3 đã đổi thành tổng mọi theme** (mục 11).
- `viewport.visible` chỉ ảnh hưởng thứ tự hàng đợi renderer (frame đang xem ở theme đang xem được chụp trước); nó không đổi mặc định của REST. Không có `theme` thì giữ theme client đang xem; chưa từng gửi thì dùng theme đầu.
- Điểm cần chú ý: `modifiers.theme.default` trong resolver chỉ bị ép thuộc `project.themes`, không bị ép bằng `themes[0]`. Hai giá trị có thể khác nhau (ví dụ resolver default `dark`, `themes: ["light","dark"]`). Server theo `themes[0]`; nếu muốn thống nhất, thêm luật ở contract.

## 6. Ghi chú về chất lượng bộ test

- Lỗi AC21 (khi sửa `system/` hoặc `tokens/`, job đầu chạy trước khi hàng đợi đủ nên frame đang xem chưa được chụp trước) đã sửa bằng `JobScheduler.enqueueMany` (`packages/core/src/job-scheduler.ts`). Test AC21 thứ hai trong `apps/server/test/live.test.ts` vốn dùng `.slice(1)` để lách lỗi cũ đã bị xoá; test nghiêm ngặt ngay phía trước nó đã kiểm đúng thứ tự.
- `packages/core/src/atomic-write-kill.test.ts` thỉnh thoảng đỏ khi cả bộ chạy song song (tiến trình con nhận tín hiệu 13 thay vì SIGKILL), chạy riêng thì xanh.
- Renderer chờ runtime `ready` trước khi chụp: renderer phục vụ HTML của frame kèm thẻ `<script src="/__studio/runtime.js">` (cùng hàm `injectRuntime` với frame origin) và chờ `window.__studio.whenReady()` (font và ảnh đã tải và giải mã). Test: `packages/renderer/src/chromium-pool.test.ts`.

## 7. Gợi ý commit message

Một dòng, không nhắc AI. Theo yêu cầu bước 0, nền móng commit riêng trước; Coder không commit (quy tắc của pipeline), người duyệt tự commit hai lần:

```
Add foundation: contract, tokens, core, NestJS server, CLI, canvas math, docs
Add Studio web: design tokens, shell, home, project canvas
```

## 8. Vòng sửa theo nghiệm thu của PO (vòng 1)

### Bước 0: chốt nền móng

- Renderer chờ runtime `ready` trước khi chụp: HTML của frame được phục vụ kèm thẻ `<script src="/__studio/runtime.js">` (cùng `injectRuntime` đã chuyển vào `packages/frame-runtime`, server dùng chung) và renderer chờ `window.__studio.whenReady()` (font, ảnh tải và `decode()` xong; lỗi ảnh coi như xong). Test: `packages/renderer/src/chromium-pool.test.ts` (ảnh PNG 6000 × 6000 không bị trống, runtime đã nạp).
- Theme mặc định: `GET …/canvas`, `GET …/checks` và `GET /snapshots/…` cùng dùng `?theme=` hoặc theme đầu của `project.themes` (mục 5). Trước đây canvas theo theme client đang xem còn checks theo theme đầu nên lệch nhau. Test mới ở `apps/server/test/rest.test.ts`.
- Mục 6 của file này đã viết lại (test AC21 thứ hai đã xoá từ vòng review trước nên mô tả cũ sai).
- Sửa lỗi nền móng phát hiện khi viết e2e: chokidar (fs.watch) bỏ sót thay đổi trong thư mục vừa được `cp -r` vào khi watcher đang chạy (đo được 5/12 lần sót, không liên quan Studio). Test hồi quy `packages/core/src/watcher.test.ts` (8 vòng). Bản sửa đầu (gắn lại thư mục mới sau 300 ms ổn định) vẫn đỏ ngẫu nhiên khi máy bận nên đã thay ở vòng review 2, xem mục "Độ ổn định của watcher" bên dưới.
- Server mở rộng nhỏ cho UI: `ProjectSummary` thêm `path`, `unreadable` (project chưa từng đọc được `project.json` vẫn được liệt kê để hiện card lỗi đọc); `CanvasResponse` thêm `name`, `themes`; `GET …/canvas` nhận `?theme=`.
- Commit: không thực hiện (pipeline cấm Coder commit). Dòng gợi ý ở mục 7.

### Spike cử chỉ (chạy trước khi viết test E4), máy Mac này

| Việc | Kết quả |
|---|---|
| CDP `Input.synthesizePinchGesture`, nguồn `mouse` | Sinh 16 đến 28 sự kiện `wheel` có `ctrlKey`; có handler `preventDefault` thì `visualViewport.scale` giữ 1, không có handler thì trang zoom lên 1,5. Chạy được cả headless lẫn Chrome có giao diện |
| Cùng lệnh, nguồn `touch` | Không sinh `wheel`, trang zoom 1,5 bất kể handler: chỉ dùng nguồn chuột cho test (Studio là app desktop) |
| `'GestureEvent' in window` trên WebKit của Playwright | `true` (research nói không sinh được cử chỉ thật, đúng; nhưng interface có sẵn). Sự kiện `gesture*` tổng hợp `dispatchEvent` chạy được và `preventDefault` có hiệu lực |
| iframe 4318 có phải OOPIF | Không: cổng khác nhưng cùng site nên cùng tiến trình, `Target.getTargets` chỉ có 1 target. Hệ quả: sự kiện trên iframe không tự lên cha, giữ lớp chắn ở chế độ Xem và chuyển tiếp qua runtime ở các chế độ sau (docs/04 mục 3.4) |
| Chu kỳ rAF | Chromium headless 16,7 ms; Chrome có giao diện trên máy này 10,0 ms (100 Hz) |

### T1 đến T4: những gì đã làm

- **T1 token và theme** (`apps/web/src/styles/`): `studio-tokens.json` (spec của mockup, thêm nhóm `blur`, `glass`, `motion` như README mockup đề nghị) → `build-tokens.ts` → `tokens.css` (`:root` chung, `:root[data-studio-theme="light|dark"]` cho màu). Theme Studio dùng thuộc tính `data-studio-theme`, tách khỏi `data-theme` của app trong frame. Bảng animation thành `--dur-*`, `--ease-*`, `--delay-tooltip`; `prefers-reduced-motion` đưa thời lượng về 0 và `components.css` tắt animation/transition. Font Inter (opsz) và JetBrains Mono đóng gói cục bộ qua `@fontsource-variable`, bỏ `@import` Google Fonts. Trang mẫu `/__tokens`; test `e2e/e1-tokens.spec.ts` so từng biến màu tính được với spec ở cả hai theme.
- **T2 shell**: `components.css` lấy từ mockup (chỉ phần E3/E4); thanh trên, panel trái/phải, breadcrumb, menu theme Studio (hệ thống/sáng/tối, lưu localStorage), thanh "Mất kết nối với server, đang thử lại" có đếm ngược và "Thử lại ngay", panel ẩn/hiện trượt 240 ms. Mọi chuỗi ở `apps/web/src/i18n/vi.ts`.
- **T3 trang chủ**: bước tạo workspace lần đầu, lưới card (ảnh bìa lấy từ ảnh chụp, tên, nền tảng, số màn, góp ý mở, lỗi chặn, thời gian tương đối), lọc Đang làm/Đã lưu trữ, sắp xếp, menu chuột phải (Mở, Đổi tên, Chọn ảnh bìa, Chép đường dẫn, Lưu trữ/Khôi phục), hộp thoại Project mới, card tự hiện khi có `project.created`; trạng thái rỗng, đang tải, lỗi đọc danh sách, card project lỗi đọc. E2E: `e2e/e3-home.spec.ts` (17 test).
- **T4 canvas**: camera ngoài React (`CameraStore`, ghi transform trong rAF, React chỉ nhận camera khi đứng yên 150 ms); wheel/chụm/⌘+cuộn/Space/nút giữa/H; gesture Safari; phím tắt ⇧0/⇧1/⇧2, ⌘=/⌘−, N/⇧N, M, ⌘\, ⌘F, Esc; nhãn theo ngưỡng 15%/6%, cỡ chữ 12 px cố định; chọn/hover; Layer có lọc không dấu; ⌘K; minimap kéo được; deep link (`frame`, `z`, `cx`, `cy`, `theme`; `replaceState`); ảnh chụp dưới 35% và iframe thật từ 35% (tối đa 8, gần tâm nhất, chỉ hiện khi runtime `ready`); công tắc theme app (iframe nhận `set-theme`, không nạp lại); live reload + viền nhấp nháy; frame lỗi khung xám có mã lỗi; tự kết nối lại 0,5 s → 8 s. E2E: `e4-canvas.spec.ts` (34), `e4-perf.spec.ts` (3), `e4-gesture-webkit.spec.ts` (2).
- **Hiệu năng** (perf-project 60 frame, 2,5 s mỗi kịch bản): Chromium headless 60 Hz: p95 16,7 ms, max 33 ms, rớt 0 đến 0,7%. Chrome có giao diện 100 Hz: p95 10,9 đến 11,9 ms, rớt 0%. Cả ba kịch bản (pan xem toàn bộ, zoom xem toàn bộ, pan ở 40% với iframe thật) đạt.
- **Độ trễ live reload** đo bằng test: ghi file xong đến lúc nội dung mới hiện trong iframe, lần chậm nhất ≤ 500 ms (ngưỡng của test; số đo từng lần nằm trong thông báo lỗi khi vượt).

### Lệch so với yêu cầu và những gì chưa làm

- Không làm: thanh chế độ Xem/Inspect/Góp ý, nút Chạy thử, Chia sẻ, chip trạng thái màn, các tab Inspect/Góp ý/Kiểm, nút Cài đặt (thuộc E6 đến E8, E12, E13 của T5/T6; PM dời). Panel phải chỉ có tab Thông tin. Nút `?` (bảng phím tắt) chưa làm, cũng không nằm trong tiêu chí.
- Bản mockup tải font từ Google Fonts; bản này dùng font cục bộ nên tên họ font là `Inter Variable`/`JetBrains Mono Variable` trong `studio-tokens.json` (khác chuỗi gốc của mockup).
- `npm run test:e2e` cần `npx playwright install chromium webkit`; ảnh chụp chuẩn (`e2e/*-snapshots`) sinh trên macOS, máy khác hệ điều hành cần sinh lại baseline.
- Chụm ngón thật trên Safari: chưa kiểm được trong môi trường tự động, cần checklist tay.

### Độ ổn định của watcher (vòng review 2)

- Nguyên nhân gốc (đo bằng script ghi cả sự kiện chokidar lẫn một `fs.watch` đệ quy độc lập): trên macOS, mọi `fs.watch` vào thư mục trong một tiến trình dùng chung một luồng FSEvents của libuv, luồng được dựng lại mỗi khi gắn hay gỡ thư mục và chỉ thật sự chạy sau một lúc. Sự kiện xảy ra trong khoảng đó bị mất ở mọi bộ theo dõi. Ở các vòng đỏ, `cp -r` chạy ngay sau khi watcher báo sẵn sàng và không bộ theo dõi nào thấy gì của cả cây chép vào, kể cả `addDir` của project. Vì vậy gắn lại thư mục mới (bản sửa cũ) không đủ.
- Bản sửa trong `packages/core/src/watcher.ts`:
  1. Trên macOS và Windows có thêm `fs.watch(root, { recursive: true })` làm lớp bổ sung (hướng 1). `startWatcher` chỉ trả về khi luồng đã nhận được sự kiện của một file thăm dò (tên có đuôi `.studio-tmp` nên index bỏ qua, xoá ngay sau đó, tối đa 5 s).
  2. Quét đối chiếu (hướng 2): mỗi thư mục mới (`addDir` của chokidar hoặc sự kiện thư mục của lớp bổ sung) được quét lại sau 300 ms ổn định. File chưa từng báo thì phát `add`, file có (mtime, kích thước) khác lần báo trước thì phát `change`.
  3. Mọi sự kiện file từ hai nguồn đi qua cùng một phép đối chiếu dấu (mtime, kích thước), nên chokidar báo lại cùng một lần ghi thì bị bỏ. Một lần ghi bằng `writeFile` (cắt rồi ghi) có thể vẫn ra hai `change` với hai dấu khác nhau; core gom thay đổi 120 ms nên không ảnh hưởng.
- Giới hạn còn lại: nếu đúng lúc người dùng sửa file mà một thư mục khác đang được tạo (luồng FSEvents đang dựng lại) thì sự kiện vẫn có thể mất; lần quét đối chiếu chỉ chạy cho thư mục mới.
- Kiểm (máy Mac này, `watcher.test.ts` giữ nguyên 8 vòng và điều kiện kiểm):
  - Giả lập máy bận bằng nhiều script cùng kịch bản chạy song song: bản trung gian (có lớp `fs.watch` đệ quy nhưng chưa có bước thăm dò) sót 14/48 vòng với 6 script; bản cuối đạt 64/64 vòng với 8 script.
  - `npx vitest run packages/core/src/watcher.test.ts` chạy song song 6 tiến trình: 6/6 xanh.
  - `npx vitest run` cả bộ 6 lần liên tiếp: 6/6 xanh, mỗi lần 320/320 test.

## 9. Mốc 2: E2E, WebKit, ảnh chuẩn, docs (Tester)

### Test đã thêm
- `e2e/e4-canvas.spec.ts`: bay 240 ms (N, ⇧N, ⇧1, ⇧2: ~120 ms nằm giữa, 300 ms bằng đích; reduced-motion tới đích ở rAF đầu), LRU iframe (biến trong `contentWindow` còn sau khi pan ra rồi về, ≤ 8 iframe theo rAF), đổi ảnh ↔ iframe (≤ 0.5 px mỗi cạnh, ≤ 1% điểm ảnh, không slot rỗng theo rAF, `src` đổi mức 0.25x/1x/2x). Test US-14 và US-15 có mã US trong tên để project webkit chọn.
- `e2e/e4-perf.spec.ts`: trace 10 s trộn pan và chụm (đoạn ở 40% có iframe thật), tỉ lệ khung lỡ < 5%; mở project có cache < 1,5 s sau khi khởi động lại server cùng `STUDIO_HOME`.
- `e2e/e6-inspect.spec.ts` (US-20 đến US-22, chuyển tiếp cử chỉ) và `e2e/e7-comments.spec.ts` (US-30 đến US-33). Đặt tên e6/e7 để chạy sau `e3-home` (test "lần đầu mở chưa có workspace" cần home còn trống).
- Ảnh chuẩn `toHaveScreenshot` sáng/tối: Inspect (empty, hover, selected, measure, not-token, app-dark), Góp ý (default, thread-open, thread-fixed, thread-wontfix, composing, send-error, all + copied, anchor-changed, empty, filter-empty). Nằm ở `e2e/e6-inspect.spec.ts-snapshots` và `e2e/e7-comments.spec.ts-snapshots`; chỉ Chromium. Đã sinh lại `e4-frame-error` vì baseline cũ chưa có thanh chế độ và tab Inspect.
- `playwright.config.ts`: project `webkit` chạy US-14, 15, 20 đến 22, 30 đến 33 (chọn bằng `grep` theo mã US) và `e4-gesture-webkit`. `test.skip` theo `browserName` có lý do: đọc clipboard, CDP pinch, vòng Tab (Safari mặc định bỏ nút khi Tab), ảnh chuẩn.
- Hạ tầng: `e2e/support/serve.mjs` thêm `SIGUSR2` để khởi động lại server mà không xoá `STUDIO_HOME` (pool Chromium dựng mới mỗi lần), ghi pid, số lần boot và số lần gọi renderer ra file cạnh `.e2e-home`; `frame-timing.ts` thêm `missedRatio`.

### Lỗi do E2E phát hiện trong code core (đã sửa)
- AC7: `#refreshFrames` đặt `force = true` ở lần quét đầu nên khởi động lại server render lại mọi frame. Coder đã sửa (`force` chỉ bật khi không phải lần quét đầu, version băm thêm `tokens/`). Test `e4-perf › mở project đã có cache` xanh (~0,16 s, renderer không được gọi lại, không có `frame.snapshot` trong 2 s đầu).
- Test live reload ≤ 500 ms (có từ trước) đôi khi đo lần đầu 500 ms trở lên khi máy bận (`frame.changed` phát trước khi render nên đây là tranh chấp CPU với hàng đợi render của test trước, các lần sau ~150 ms). Đã thêm một lượt khởi động không tính vào số đo ở đầu vòng lặp; ngưỡng 500 ms cho ba lần đo thật giữ nguyên.

### Kết quả chạy (vòng sửa 1)
- `npx playwright test` (chromium và webkit, 1 worker): **181 đạt, 9 bỏ qua, 0 đỏ, 0 did not run** (chromium 127 đạt, webkit 54 đạt), khoảng 5,6 phút.
- 9 bỏ qua đều theo `browserName`, có lý do trong code: đọc clipboard (Inspect, Chép cho agent: 2 ở webkit), CDP pinch (1 ở webkit), `GestureEvent` tổng hợp chỉ có ở WebKit (1 ở chromium), vòng Tab trong popover (1 ở webkit), ảnh chuẩn chỉ cho Chromium (4 ở webkit).
- `npx vitest run` cả bộ: 58 file, 558 test, xanh 3 lần liên tiếp (~48 s mỗi lần). Các test bộ sinh perf-project (`fixtures.test.ts`) và kill (`atomic-write-kill.test.ts`) có timeout riêng 20 s.
- Ảnh chuẩn E4 đã sinh lại sau khi xem ảnh diff: `e4-offline`, `e4-canvas-default`, `-selected`, `-app-dark`, `-studio-dark`, `-empty`, `-loading`. Khác biệt chỉ gồm nhóm Xem/Inspect/Góp ý ở thanh trên, tab Inspect/Góp ý, ghim và số góp ý trên nhãn frame, ô `S07.timer` của fixture, và ảnh frame ở zoom 17% nay dùng mức 0.25x (WebP thu nhỏ bằng sharp thay vì trình duyệt thu nhỏ ảnh 2x). Dòng "Phiên bản" trong panel Thông tin là hash thật của fixture và tokens, nên đổi fixture thì phải sinh lại các ảnh chụp có panel này.
- `e4-canvas-empty` phụ thuộc ngữ cảnh chạy: project `so-tay-giao-thong` do `e3-home` tạo qua UI có một theme (`['dark']`) nên nhóm "Theme app" ẩn; chạy riêng file e4 thì CLI tạo project hai theme nên nhóm này hiện. Ảnh chuẩn sinh theo ngữ cảnh chạy đầy đủ (chạy `e3-home` trước `e4-canvas`); chạy riêng `e4-canvas.spec.ts` thì test này đỏ vì lý do đó, không phải lỗi UI.

### Lệch so với docs/request
- Giữ ⌘K tự viết, không dùng cmdk (đã ghi ở mục 8).
- Cách đọc "khung vượt 16,7 ms": khung có delta rAF > 1,5 lần chu kỳ rảnh đo ngay trước trace (60 Hz: ngưỡng 25 ms; màn 100 Hz: 15 ms), không cố định 16,7 ms. Ghi ở docs/04 mục 10.
- Bộ mockup đọc được, nhưng Tester không đối chiếu từng điểm ảnh với `screens/*.html`: ảnh chuẩn sinh từ UI hiện tại và chỉ khẳng định không hồi quy, chưa phải bằng chứng khớp mockup. Người duyệt cần xem ảnh trong PR.
- Trạng thái "Đã sửa" ở bộ lọc chỉ gồm `fixed`; `wontfix` chỉ hiện ở Tất cả.
- WebKit: popover không bẫy được Tab bằng nút (hành vi mặc định của Safari), nên vòng Tab chỉ kiểm ở Chromium.
- Test hiệu năng chạy Chromium headless 60 Hz; số liệu Chrome có giao diện cần `PERF_CHROME=1`.
- Ảnh chuẩn sinh trên macOS; máy khác hệ điều hành phải sinh lại.
- `npm test`: hai test bộ sinh perf-project và hai test kill từng hết giờ 5 s khi chạy cả bộ song song; đã đặt timeout riêng 20 s (xem "Kết quả chạy").

### Checklist chụm trên Safari thật (làm tay)
1. Safari trên MacBook có trackpad, mở canvas ở Chế độ Xem: chụm hai ngón, canvas zoom quanh con trỏ, trang không zoom.
2. Chuyển sang Inspect, đặt con trỏ trên iframe, chụm: canvas zoom, `visualViewport.scale` vẫn 1.
3. Giữa cú chụm đưa con trỏ ra rồi vào iframe: không có nhảy zoom, lớp chắn tắt sau `gestureend`.
4. Chế độ Góp ý: chụm, cuộn hai ngón (pan) và phím V/I/C, Esc khi focus trong iframe.
5. Tab trong popover thread: ghi nhận Safari mặc định bỏ qua nút (xem lệch ở trên).

## 10. Mốc 3, task đầu: bộ đo hiệu năng bộ kiểm, contract, dependency (Coder)

### Số đo (AC8)
Chạy: `npm run prepare:dist && node scripts/bench-checks.mjs --runs 20` (thêm `--json file` để lưu số thô). Máy Mac này, Chromium headless của Playwright 1.64, viewport 412×892, `deviceScaleFactor` 2, 20 lần mỗi frame (bỏ 2 lần khởi động), p95 tính bằng thứ hạng gần nhất. Kiến trúc đo là kiến trúc hiện tại: mỗi job một cặp (phiên bản, theme) với context và page riêng, hai job chạy song song như hàng đợi của core. Ba frame: nhẹ (7 phần tử chữ), nhiều chữ tiếng Việt (240 phần tử chữ có dấu, trang dài), nặng ảnh (8 ảnh PNG 900×900 ≈ 3 MB, chữ nằm trên ảnh, trang dài).

| Bước (p95, ms) | Nhẹ | Nhiều chữ | Nặng ảnh |
|---|---:|---:|---:|
| Mở page (context mới, goto, runtime `whenReady`) | 61 | 64 | 100 |
| Bước font (đánh dấu lá + DOM.querySelectorAll + `CSS.getPlatformFontsForNode` tuần tự) | 9 | 68 | 13 |
| ↳ riêng các lệnh `getPlatformFontsForNode`, một lệnh gọi | 0,5 | 0,4 | 0,7 |
| Ảnh ẩn chữ (style ẩn chữ + chụp full-page + giải mã pngjs + quét hộp chữ) | 87 | 86 | 258 |
| ↳ riêng ảnh chụp / giải mã pngjs | 60 / 22 | 62 / 21 | 195 / 56 |
| Đổi theme cùng page (`data-theme` + ép transition none + double rAF) | 34 | 34 | 36 |
| Theme thứ hai cùng page (ảnh thường + ảnh ẩn chữ, sau khi đổi) | 119 | 134 | 487 |
| Theme thứ hai theo kiến trúc hiện tại (job mới: mở + ảnh thường + ảnh ẩn chữ) | 189 | 244 | 588 |
| Job theme đầu (mở + font + ảnh thường + ảnh ẩn chữ) | 195 | 271 | 568 |
| **Cặp 2 theme chạy song song (wall-clock)** | **246** | **461** | **1029** |
| Cộng dồn 2 job nối tiếp | 379 | 557 | 1274 |
| `ChromiumPool.render` hiện tại (1 job, chưa có luật, gồm ảnh sharp và bản đồ node) | 135 | 180 | 408 |

### Kết luận
- Tổng cặp 2 theme p95 lớn nhất là 1,03 s (frame nặng ảnh), dưới ngưỡng 3 s; cộng dồn nối tiếp cũng chỉ 1,27 s. `getPlatformFontsForNode` p95 cả bước tối đa 68 ms, mỗi lệnh gọi < 1 ms, thấp hơn nhiều so với ngưỡng 500 ms. **Không đề xuất đổi phương án** trong research: giữ gọi `getPlatformFontsForNode` trên mọi phần tử lá có chữ, ảnh ẩn chữ full-frame, mỗi theme một job.
- Chi phí lớn nhất là chụp ảnh khi frame nặng ảnh: ảnh ẩn chữ 195 ms cho riêng lần chụp. Còn dư gấp ~3 lần ngân sách, chưa cần chụp clip riêng từng vùng.
- Đổi theme cùng page tiết kiệm khoảng 70 đến 100 ms mỗi frame so với mở job mới (không phải mở page và chờ ảnh), nhưng khi hai job chạy song song thì wall-clock của cặp đã nằm trong ngân sách. Quyết định giữ "mỗi job một cặp" hay chuyển sang đổi theme cùng page để task Core/Renderer chọn; số đo không buộc phải đổi.

### Giới hạn của số đo (đừng đọc quá mức)
- Chưa có luật nào chạy: số đo gồm các lời gọi Playwright/CDP và xử lý pixel mà research chọn, **chưa** gồm thời gian của 46 luật DOM và quét css-tree. Task STYLE/LAYOUT/ASSET phải đo lại tổng sau khi có đủ luật, test tích hợp 3 s trên S07 (2 theme, 5 lần, lần chậm nhất ≤ 3 s) vẫn là phép thử cuối.
- Font của frame mẫu là `system-ui` (không `@font-face` nạp file), nên `getPlatformFontsForNode` chưa đo trường hợp font web tải chậm. Ảnh là PNG nhiễu sinh trong bộ nhớ (không có ảnh thật trong sample-project).
- Máy phát triển, không phải CI; thời gian 3 s trên máy CPU yếu có thể khác. Test tích hợp nên đặt ngưỡng đúng 3 s như yêu cầu và không nới.

### Contract (task này)
- `CheckFindingSchema` có `theme` (bắt buộc, `ThemeName`). Thêm `WaivedFindingSchema` / `WaivedFrameChecksSchema` (finding kèm `waived?: Waiver`, chỉ có ở phản hồi server, không ghi file kết quả). `FrameChecksResponse.checks` nay là `WaivedFrameChecks` (finding không có `waived` vẫn hợp lệ nên code hiện có không đổi).
- `api.ts`: `FrameStatusBodySchema { status }`, `AddWaiverBodySchema { rule, node, reason }` (`reason` không `min(1)` để server trả `REASON_REQUIRED` thay vì lỗi schema chung, giống `PatchCommentBody`), `ProjectChecksResponse` (theo frame, theo theme, `status` pending|ready|error, `counts` block/should/hint chưa miễn trừ), `GateErrorCode`, `GateBlockedError` (có `blocking[]`). `ScreenStatusSchema` tách khỏi `ScreenSchema` để dùng chung (JSON Schema sinh ra không đổi, `schema:export` không tạo thay đổi file).
- Không thêm gì vào `events.ts`: hai mã lỗi là lỗi REST (body `{ statusCode, code, message }`), chưa có sự kiện WS nào cần đổi. Nếu task Core/UI cần sự kiện cho đổi trạng thái hay thêm miễn trừ thì thêm khi đó. Mã HTTP của `GATE_BLOCKED` chưa chốt (đề xuất 409), để task REST quyết cùng `STATUS` trong `apps/server/src/common/errors.ts`; `REASON_REQUIRED` đã có ở `StudioErrorCode` của core (400).

### Dependency (gom ở task này, task sau không đụng lockfile)
- `packages/checks`: `css-tree` ^3.2.1, `pngjs` ^7.0.0; dev: `@types/css-tree` ^3.2.0, `@types/pngjs` ^6.0.5 (không có `@types` mới hơn cho pngjs 7).
- `packages/cli`: thêm `@studio/renderer`, `@studio/checks`; `@studio/tokens` chuyển từ devDependency sang dependency vì lệnh `tokens build` sẽ chạy lúc runtime. Không có `@nestjs/*`. `packages/cli/tsconfig.json` thêm references tới `checks`, `renderer`, `tokens` để `tsc -b` build đúng thứ tự khi task sau import.

## 11. Mốc 3, task cuối: docs, quyết định bị đổi tiền đề, lệch so với research (Coder)

### Số đo p95 (AC8)
Bảng đầy đủ của task đo ở mục 10 (chạy lại bằng `node scripts/bench-checks.mjs --runs 20`). Số đo lại khi đã có đủ 46 luật, máy Mac này, Chromium headless, 412×892 ở `deviceScaleFactor` 2:

| p95 (ms) | Nhẹ | Nhiều chữ | Nặng ảnh |
|---|---:|---:|---:|
| Cặp 2 theme song song, trước khi có luật (mục 10) | 246 | 461 | 1029 |
| `ChromiumPool.render` một job, đủ 46 luật (gồm ảnh sharp, bản đồ node, `runChecks`) | 208 | 434 | 513 |
| Cả bước đo font (`getPlatformFontsForNode`), p95 lớn nhất trong ba frame | 41 | | |

Test tích hợp AC8 (`e2e/e8-checks.spec.ts`): ghi S07 của sample-project, đợi `frame.checks` của cả hai theme, 5 lần: 455, 416, 446, 445, 403 ms, lần chậm nhất 455 ms so với ngưỡng 3 s. Hai ngưỡng đổi phương án trong research (p95 `getPlatformFontsForNode` > 500 ms; ảnh ẩn chữ quá chậm) đều không chạm, nên giữ nguyên phương án. Đây là máy phát triển, chưa phải CI.

### Quyết định cũ bị đổi tiền đề
Mỗi dòng: tiền đề cũ, tiền đề mới, và quyết định cũ nào phải sửa theo.

| Quyết định cũ | Tiền đề cũ | Tiền đề mới | Đã sửa thế nào |
|---|---|---|---|
| `blockingErrors` đếm theo theme đầu (mục 5 của file này, `getProjectSummaries`) | Kết quả kiểm chỉ ra theo một theme, nên theme đầu là đại diện | Luật màu chạy ở mọi theme (AC6); một frame đạt ở sáng vẫn có thể có lỗi Chặn ở tối | `blockingErrors` là tổng lỗi Chặn chưa miễn trừ gộp mọi theme của project, chỉ tính kết quả còn hiệu lực. `GET …/checks` và cổng chặn cũng xét mọi theme. `GET …/frames/:id/checks` và `canvas` vẫn mặc định theme đầu (đó là chọn theme hiển thị, không phải đếm lỗi) |
| Khoá cache kết quả kiểm = phiên bản frame (HTML, CSS, `system/`, `tokens/`) | Kết quả kiểm chỉ phụ thuộc phiên bản | Luật đọc thêm `fixtures.json`, `glossary.json`, `SOURCES.json`, danh sách frame và `states` (C-COPY-07/08, C-ASSET-02, C-CONTRACT-02/03, C-LAYOUT-07), cùng `themes` và `contentLanguage` | Kết quả ghi kèm `inputs` (băm các đầu vào trên); hết hiệu lực khi phiên bản hoặc `inputs` đổi. File kết quả cũ không có `inputs` coi như hết hiệu lực nên bản cache của mốc 2 bị tính lại một lần. `waivers` và `status` không nằm trong khoá: `waived` và `counts` tính lúc đọc nên miễn trừ không tốn job render |
| Chip trạng thái "Đang review" (mockup d1, `canvas.html`) | Tên của `in-review` trong mockup mốc 2 | docs/05 và E8-S3 gọi là "Chờ duyệt"; README mockup d3 đã chốt đổi trên toàn Studio | Nhãn là Nháp / Chờ duyệt / Cần sửa / Đã duyệt (`apps/web/src/i18n/vi.ts`, nhóm `status`). Canvas trước đó chưa có chip trạng thái ở nhãn frame lẫn cây layer, nên task UI thêm `CanvasFrame.status` và chip. `grep -r "Đang review" apps/web` ra 0 dòng; e2e AC15 giữ test này. |
| Cổng chặn xét frame đang xem ở theme đang xem (cách hiểu ngầm của US-41) | Một frame, một kết quả | Màn có nhiều state × nhiều theme | Cổng xét mọi frame của màn (index và từng state) × mọi theme; frame chưa kiểm được cũng giữ cổng. Ghi ở docs/03 mục 5 |
| `docs/03` mục 5: "Frame `approved` bị sửa file thì tự về `in-review` và ghi nhật ký" (chưa nói ghi vào đâu, sửa file nào) | Câu mô tả chung | Phải chọn file kích hoạt và nơi ghi | Kích hoạt khi phiên bản bất kỳ frame của màn đổi; sửa riêng `screen.json` thì không (nếu có, thêm miễn trừ sẽ đẩy màn approved về in-review). Nhật ký ở `.studio/status-log.jsonl` (nằm trong thư mục sinh, bỏ qua git) |
| `docs/04` mục 6: CLI "dùng thẳng `contract`, `renderer`, `checks`" | CLI gọi gói con | CLI gọi `@studio/core` (đề xuất ở mục 1 của file này), thêm `tokens`; có `server.json` để dùng chung renderer | Đã sửa docs/04 mục 6 |

Chỗ docs/02 chưa khớp code (không sửa vì ngoài danh sách): docs/02 mục 4.2 mô tả chấm trên nhãn frame "vàng nếu chỉ có nên sửa"; code chỉ hiện chấm đỏ khi có lỗi Chặn chưa miễn trừ và không hiện gì khi chỉ có Nên sửa/Gợi ý (theo mockup check-panel).

### Lệch so với research
- **Giữ `context.route`, không bỏ**: research kết luận "không dùng page.route". Renderer của mốc 1 đã phục vụ HTML của frame và runtime qua `context.route` (cùng `injectRuntime` với frame origin), nên bộ kiểm chạy trên đúng trang đó. Nếu bỏ phải đổi cách renderer nạp frame, ngoài phạm vi. Hệ quả: chưa có lưới thứ hai của C-ASSET-05 (CDP Network `requestWillBeSent`, `loadingFailed` với `blockedReason: csp`) mà research đề xuất; C-ASSET-05 hiện chỉ quét tĩnh `<style>`, `style=""`, file CSS, `@font-face`, `url()`, `@import`, cộng `src`/`srcset`/`<link>` trong DOM. Không bật `bypassCSP`.
- **Một page một theme, không đổi `data-theme` trên cùng page**: research đề xuất đổi theme trên cùng page rồi chờ double rAF. Số đo (mục 10) cho thấy cách đó nhanh hơn 70 đến 100 ms mỗi frame, nhưng cặp hai job song song đã nằm trong ngân sách (p95 ≤ 1,03 s so với 3 s), và mỗi job một cặp (phiên bản, theme) khớp với cache, hàng đợi ưu tiên và file kết quả theo theme có sẵn. Chi phí: mở page hai lần.
- Luật không phụ thuộc màu chỉ chạy ở theme đầu (research nói theme thứ hai chỉ chạy luật màu và chụp ảnh): giống research, ghi lại để rõ rằng nó thực hiện ở mức job.
- Không dùng axe-core, tự viết toàn bộ mục 1.2: giống research. Đã sửa docs/05 mục 1.2 và 1.6 theo đó.

### Việc docs đã sửa ở task này
- `docs/05` mục 1.2 (tương phản hai đường, min trên mọi điểm ảnh, ngưỡng viền control và icon), mục 1.6 (C-ASSET-03 dùng `CSS.getPlatformFontsForNode`, bỏ `document.fonts.check`).
- `docs/04` mục 5.2 (một page một theme, khoá cache kiểm, `snap`), 5.3 (endpoint mới, cổng chặn, mã lỗi, `server.json`, `blockingErrors` gộp theme), 6 (phát hiện server, mã thoát, đầu ra `tokens build`, `check`, `snap`, `status`).
- `docs/03` mục 5 (phạm vi cổng chặn, nhật ký status).

### Chưa làm / lệch so với docs
- `studio check --changed`, `--project-wide` (docs/05 mục 1.8, C-XF-*), `studio snap --full`: chưa làm; docs/04 mục 6 đã ghi. Các lệnh `review *`, `export *`, `service` chưa thuộc mốc này.
- `.studio/index.json`, ảnh 1× và 0.25× WebP: docs/04 mục 5.1 và 5.2 vẫn mô tả mốc sau; đã ghi ở mục 1 (đề xuất) của file này.
- `npm test` có một test flaky khi chạy cả bộ song song (chạy riêng thì xanh); ảnh chuẩn e2e sinh trên macOS.
