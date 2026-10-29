# 04 · Kiến trúc

## 1. Tổng quan

```
┌──────────────── Trình duyệt / PWA ────────────────┐
│ apps/web (React)                                   │
│  ┌──────────┐  ┌────────────────────────────────┐  │
│  │ Panels   │  │ Canvas                         │  │
│  │ Layer,   │  │  world (CSS transform)         │  │
│  │ Inspect, │  │   ├ frame: <img> snapshot      │  │
│  │ Comment, │  │   └ frame: <iframe> ─┐         │  │
│  │ Kiểm     │  │  overlay (SVG, màn hình) │     │  │
│  └──────────┘  └──────────────────────────┼─────┘  │
│        ▲ REST + WebSocket          postMessage      │
└────────┼──────────────────────────────────┼────────┘
         │                                  │
┌────────┴─── apps/server (NestJS 12) ────┴──────────┐
│ :4317 app + API + WS     :4318 frame origin        │
│  (NestFactory #1, /ws)   (NestFactory #2, static)  │
│  ┌─────── packages/core (tạo ngoài Nest) ──────┐   │
│  │ index (bộ nhớ) ◄── watcher (chokidar)       │   │
│  │ renderer pool (Playwright Chromium)         │   │
│  │  ├ snapshot   ├ checks   └ figma-plan       │   │
│  └─────────────────────────────────────────────┘   │
└────────┬───────────────────────────────────────────┘
         │ đọc/ghi file
   $STUDIO_HOME (workspaces/…/projects/…)
         ▲
         │ đọc/ghi file, gọi packages/core trực tiếp khi server tắt
   packages/cli (`studio`)  ◄──  packages/mcp (MCP stdio)  ◄── agent
```

## 2. Stack và cấu trúc repo

Repo `DH-Design-Studio`, npm workspaces, ESM toàn repo (`"type": "module"`, `moduleResolution: nodenext`). Máy có npm 11, chưa có pnpm.

```
apps/
  web/              React 19 + Vite + TypeScript
  server/           NestJS 12 trên platform-fastify: hai app (4317, 4318) nối vào packages/core; controller và gateway chỉ gọi core
packages/
  contract/         zod schema, type, JSON Schema xuất ra, migration
  core/             lõi thuần TS không phụ thuộc Nest: STUDIO_HOME, ghi nguyên tử, slug, index, watcher, hàng đợi render, thao tác workspace/project
  tokens/           DTCG 2025.10 → tokens.css, tokens.contrast.json, biến Figma
  renderer/         pool Playwright: snapshot, đo DOM, figma-plan
  checks/           luật kiểm (05-quality-gates.md), chạy trên DOM đã render
  frame-runtime/    script chèn vào mọi frame khi hiển thị
  cli/              lệnh `studio`
  mcp/              MCP server (stdio) bọc CLI
  ui/               component chrome của Studio (dùng Radix primitives)
fixtures/
  sample-project/   project mẫu 12 frame cho test
  perf-project/     sinh tự động 60 frame cho test hiệu năng
docs/
```

Thư viện chính:

| Việc | Chọn | Ghi chú |
|---|---|---|
| UI | React 19, Vite 8 | |
| State | Zustand, chia store: camera, selection, project, comments | Camera **không** đi qua React render mỗi khung hình (mục 3.2) |
| Primitive tiếp cận | Radix UI (Dialog, Popover, DropdownMenu, Tooltip, Tabs) | Tự style bằng token ở 02-studio-ux-ui.md |
| Bảng lệnh | cmdk | |
| Icon chrome | lucide-react | |
| Server | NestJS 12.3 trên `@nestjs/platform-fastify` (Fastify 5) | Hai `NestFactory.create`, cùng nghe `127.0.0.1`, dùng chung một `StudioCore` tạo ngoài Nest rồi đưa vào bằng `useValue`. Tự bắt SIGINT/SIGTERM thay vì `enableShutdownHooks` |
| WebSocket | `WsAdapter` mặc định của Nest (`@nestjs/platform-ws`, `ws` 8) | Chỉ trên app 4317, đường dẫn `/ws`, tin nhắn `{ "event": …, "data": … }`; event lạ và chuỗi không phải JSON bị bỏ qua, kết nối vẫn mở |
| Validation | zod 4 qua `StandardSchemaValidationPipe` của Nest | Không dùng nestjs-zod. Body sai trả 400 kèm `issues[].path`. JSON Schema xuất bằng `z.toJSONSchema` |
| Phục vụ frame | `@fastify/static` (`serve: false`) | App 4318 chỉ có một handler GET; chèn runtime, đặt CSP |
| Theo dõi file | chokidar 5 | Nằm trong `packages/core` |
| Trình duyệt headless | Playwright (Chromium) | Một browser sống lâu, 2 đến 4 page |
| So ảnh | pixelmatch + pngjs | |
| Ảnh thu nhỏ | sharp | |
| ID | ulid | |
| CLI | commander 15 | |
| MCP | @modelcontextprotocol/sdk | |
| Test | Vitest, Playwright Test | |
| Ngôn ngữ, lint | TypeScript 6, ESLint 10 (flat config) + typescript-eslint | |
| Build, dev | `tsc -b` (project references) cho packages và apps; `nest start -b swc -w --type-check` khi dev server; esbuild cho `frame-runtime`; Vite 8 cho `apps/web` | Không dùng tsup |

## 3. Canvas

### 3.1 Toán camera

- Camera `{ x, y, z }`: điểm thế giới `w` hiện ở điểm màn hình `s = w · z + (x, y)`.
- Phần tử `world` có `transform: translate(x px, y px) scale(z)`, `transform-origin: 0 0`.
- Zoom quanh điểm màn hình `p` từ `z1` sang `z2`: `x' = p.x − (p.x − x) · z2 / z1`, tương tự với `y`.
- Chụm ngón Chromium: sự kiện `wheel` có `ctrlKey = true`, `z2 = z1 · exp(−deltaY · 0.01)`. Safari: `gesturestart` / `gesturechange` / `gestureend`, `z2 = zStart · event.scale`. Cả hai đều `preventDefault()` để chặn zoom trang. Listener gắn với `passive: false` trên phần tử canvas.
- Cuộn thường (không `ctrlKey`): pan theo `deltaX`, `deltaY`. `deltaMode` dòng/trang thì quy ra pixel.
- Kẹp `z` trong [0.02, 8]. Hàm thuần, có unit test cho: zoom giữ điểm dưới con trỏ, kẹp, vừa khung (fit) với lề 64 px.

### 3.2 Hiệu năng khung hình

- Sự kiện gesture cập nhật camera trong một ref và ghi thẳng `style.transform` trong `requestAnimationFrame`. React chỉ nhận camera mới khi đứng yên 150 ms (cho minimap, URL, chọn mức chi tiết).
- Trong lúc chuyển động: `will-change: transform` trên `world`. Đứng yên 150 ms thì bỏ `will-change` để Chromium vẽ lại chữ sắc nét ở mức zoom mới.
- Nhãn frame, viền chọn, ghim comment, đường đo vẽ ở **lớp overlay theo toạ độ màn hình** (SVG hoặc div định vị tuyệt đối), không nằm trong `world`, để giữ cỡ cố định và nét 1 px. Overlay cập nhật trong cùng rAF với camera.

### 3.3 Mức chi tiết và ảo hoá

- Tính tập frame nhìn thấy: giao hộp frame (toạ độ thế giới) với vùng nhìn mở rộng 25%.
- Frame ngoài vùng nhìn: không render gì ngoài khung giữ chỗ.
- Frame trong vùng nhìn:
  - `z < 0.35`: `<img>` ảnh chụp. Chọn mức ảnh theo `z × devicePixelRatio`: 0.25×, 1×, 2× (sinh sẵn bằng sharp).
  - `z ≥ 0.35`: `<iframe>` thật, tối đa 8 iframe sống (LRU). Vượt quá thì frame xa tâm nhất trả về ảnh.
- Đổi ảnh sang iframe: tạo iframe ẩn chồng đúng vị trí, chờ runtime báo `ready` (font và ảnh đã tải), rồi mới hiện và gỡ ảnh. Không nhấp nháy.
- Mục tiêu: 60 fps khi pan/zoom với `fixtures/perf-project` (60 frame) trên MacBook M1, Chrome mới nhất. Đo bằng delta giữa các `requestAnimationFrame` trong Playwright (mục 10).

### 3.4 Sự kiện qua iframe

- Ở chế độ Xem: một lớp chắn trong suốt phủ lên mọi iframe, canvas nhận hết sự kiện.
- Ở chế độ Inspect, Comment, và khi tương tác trong frame: runtime trong iframe bắt `wheel` và `gesture*`, chuyển về cửa sổ cha bằng `postMessage` (kèm toạ độ đã đổi sang toạ độ cha) và `preventDefault()`. Ngoại lệ: vùng `.scroll` của frame đang được cuộn bằng cuộn thường khi ở chế độ tương tác.
- Không để zoom gốc của trình duyệt chen vào khi con trỏ đi ra/vào iframe giữa chừng một cú chụm: gesture đang diễn ra thì giữ lớp chắn cho tới `gestureend` hoặc 200 ms không có sự kiện.

## 4. Phục vụ frame và runtime

- Frame được phục vụ ở **origin riêng** `http://127.0.0.1:4318/<workspace>/<project>/...`, khác cổng với app (4317). Chính sách bảo mật nội dung (CSP) cho frame: `default-src 'self'; img-src 'self' data:; font-src 'self'; style-src 'self' 'unsafe-inline'`. CSP đồng thời ép luật "không tài nguyên từ mạng".
- Khi trả HTML của frame, server chèn trước `</body>`: `<script src="/__studio/runtime.js" data-frame="S07" data-mode="canvas"></script>`. File nguồn không chứa script này.
- iframe: `sandbox="allow-scripts allow-same-origin"` (same-origin ở đây là với origin 4318, không phải app).
- Runtime (`packages/frame-runtime`, < 15 KB nén) làm:
  - báo `ready` khi `document.fonts.ready` và mọi ảnh đã tải;
  - hit-test theo `data-node` gần nhất, gửi hộp (rect) và style tính sẵn cho cha vẽ overlay;
  - tra token ngược: map giá trị tính được → tên biến CSS, từ `tokens.css` đã nạp;
  - giải neo comment: `node` → rect; không có thì tìm theo `textQuote`;
  - prototype: bắt click trên `[data-nav]`, báo cha chuyển màn;
  - chuyển tiếp wheel/gesture (mục 3.4);
  - báo lỗi JS, ảnh hỏng, font thiếu.
- Giao thức `postMessage` có kiểu trong `packages/contract/src/runtime-messages.ts`, có `version`. Cha kiểm `event.origin`.

## 5. Server

`apps/server` là NestJS 12 trên `platform-fastify`. `main.ts` tạo `StudioCore` (từ `packages/core`) **ngoài Nest**, rồi gọi `NestFactory.create` hai lần, một cho app 4317 và một cho frame origin 4318, đưa cùng một core vào cả hai bằng `useValue`. Module chỉ nối dây; controller và gateway chỉ gọi core, không chứa nghiệp vụ. Tắt theo thứ tự: app frame, app chính, core (tự bắt SIGINT/SIGTERM).

- Validation (param, query, body REST và payload WS) bằng `StandardSchemaValidationPipe` với schema zod từ `packages/contract`. Body sai trả 400 kèm `issues[].path`.
- WS dùng `WsAdapter` mặc định, chỉ trên app 4317 tại `/ws`. Mọi tin nhắn có dạng `{ "event": "<tên>", "data": { … } }` theo cả hai chiều.
- Server kiểm `Host` ở mọi request và `Host`/`Origin` của WS upgrade; giá trị lạ trả 403.

### 5.1 Index và theo dõi file

- Khởi động: quét `$STUDIO_HOME`, parse mọi `workspace.json`, `project.json`, `screen.json`, comment, review vào index trong bộ nhớ. Lưu bản tóm tắt vào `.studio/index.json` từng project để lần sau mở nhanh.
- chokidar (trong `packages/core`) theo dõi toàn bộ `$STUDIO_HOME/workspaces`, bỏ qua `.studio/`, `exports/`, `.git/`.
- Đổi file → gom (debounce) 120 ms theo frame → tính lại phiên bản → phát sự kiện. Đổi trong `system/` hoặc `tokens/` → mọi frame của project bẩn, ưu tiên frame đang nhìn thấy (client gửi danh sách frame nhìn thấy qua WS).
- JSON hỏng hoặc không qua schema: giữ bản hợp lệ gần nhất, phát `project.error` có đường dẫn và lỗi zod.

### 5.2 Renderer pool

- Một Chromium sống lâu, 2 đến 4 page, hàng đợi có ưu tiên (frame nhìn thấy > frame bẩn khác > việc nền).
- Việc của mỗi lần render một frame: tải với `deviceScaleFactor: 2` đúng kích thước thiết bị → chờ runtime `ready` → chụp PNG → sinh mức ảnh 0.25×, 1× (WebP) → chạy checks trên cùng page → ghi `.studio/snapshots/<frame>/<version>/<theme>@{2x,1x,0.25x}` và `.studio/checks/<frame>/<version>/<theme>.json`. Mỗi (phiên bản, theme) chụp riêng; project có `themes: ["light","dark"]` thì mỗi frame có hai ảnh.
- Kết quả theo (phiên bản, theme); đã có thì không render lại. Hàng đợi ưu tiên frame đang xem ở theme đang xem. Frame treo, ném lỗi hay thiếu file chỉ ra bản ghi lỗi `{code, file, message}` của riêng frame đó, pool vẫn chạy.
- Mục tiêu: frame đổi → iframe đang mở cập nhật ≤ 500 ms; ảnh chụp và kết quả kiểm ≤ 3 s.

### 5.3 API REST (cổng 4317, chỉ `127.0.0.1`)

| Method | Đường dẫn | Việc |
|---|---|---|
| GET | `/api/workspaces` | Danh sách workspace kèm số project |
| POST | `/api/workspaces` | Tạo workspace |
| GET | `/api/workspaces/:ws/projects` | Project kèm tóm tắt (số màn, góp ý mở, lỗi chặn, cập nhật) |
| POST | `/api/workspaces/:ws/projects` | Tạo project theo khuôn mẫu |
| PATCH | `/api/projects/:ws/:p` | Đổi tên, ảnh bìa, lưu trữ |
| GET | `/api/projects/:ws/:p/canvas[?theme=]` | Page, section, frame và vị trí đã tính; không có `theme` thì theo theme đầu của `project.themes` (cùng quy tắc với `checks`) |
| GET | `/api/projects/:ws/:p/frames/:id/checks[?theme=]` | Kết quả kiểm của phiên bản hiện tại; không có `theme` thì theo theme đầu của `project.themes` |
| POST | `/api/projects/:ws/:p/frames/:id/status` | Đổi trạng thái màn (kiểm cổng chặn) |
| POST | `/api/projects/:ws/:p/frames/:id/waivers` | Thêm miễn trừ |
| GET/POST | `/api/projects/:ws/:p/comments` | Đọc / tạo thread |
| POST | `/api/projects/:ws/:p/comments/:id/messages` | Trả lời |
| PATCH | `/api/projects/:ws/:p/comments/:id` | Đổi trạng thái |
| GET | `/api/projects/:ws/:p/reviews` | Các vòng review |
| GET | `/api/projects/:ws/:p/compare?frame=S07&a=<ver>&b=<ver>` | Ảnh khác biệt và % thay đổi |
| GET | `/snapshots/:ws/:p/:frame/:version/:level[?theme=]` | Ảnh chụp (cùng quy tắc `theme` mặc định) |
| POST | `/api/projects/:ws/:p/exports/static` · `/figma-plan` | Xuất |

### 5.4 Sự kiện WebSocket

`project.created`, `project.updated`, `project.error`, `frame.changed { id, version }`, `frame.snapshot { id, version, levels }`, `frame.checks { id, version, counts }`, `comment.created`, `comment.updated`, `review.updated`, `server.busy { queue }`. Client → server: `viewport.visible { frames, project?, theme? }`. `project` bỏ trống thì áp cho mọi project có frame đó; `theme` bỏ trống thì giữ theme đang xem, và nếu chưa từng gửi thì dùng theme đầu tiên của `project.themes`.

Mọi tin nhắn có dạng `{ event, data }`; `data` của sự kiện về frame mang thêm `project` (`<ws>/<slug>`) và `theme`. Sự kiện `frame.error { project, id, version, theme, code, file, message }` báo frame render lỗi (chỉ frame đó). Event lạ hoặc chuỗi không phải JSON bị bỏ qua, kết nối vẫn mở.

Client tự kết nối lại với lùi dần 0.5 s → 8 s; kết nối lại xong thì tải lại phần dữ liệu thay đổi theo `sinceVersion`.

## 6. CLI `studio`

- Chạy được **khi server tắt**: CLI dùng thẳng `packages/contract`, `renderer`, `checks`. Server bật thì CLI dùng chung renderer qua API để không mở thêm Chromium.
- Mọi lệnh có `--json`. Mã thoát: `0` ổn, `1` sai cú pháp, `2` còn lỗi chặn, `3` không tìm thấy, `4` dữ liệu không hợp lệ.
- Tham chiếu project dạng `<workspace>/<project>`; trong thư mục project thì bỏ qua được.

| Lệnh | Việc |
|---|---|
| `studio workspace create <slug> --name` | Tạo workspace |
| `studio project create <ws>/<slug> --name --platform android --device android-medium --lang vi` | Tạo project theo khuôn mẫu (có sẵn base.css, khung thiết bị, tokens mẫu, .gitignore) |
| `studio screen create <ws>/<p> S07 --name "Làm bài thi" --section theory [--state het-gio:"Hết giờ"]` | Sinh thư mục màn và file mẫu |
| `studio tokens build <ws>/<p>` | DTCG → tokens.css, tokens.contrast.json |
| `studio check <ws>/<p> [--frame S07] [--changed]` | Chạy bộ kiểm |
| `studio snap <ws>/<p> --frame S07 [--full] [--out dir]` | Ảnh PNG 1× và 2×, in đường dẫn |
| `studio status <ws>/<p> S07 in-review` | Đổi trạng thái (bị chặn nếu còn lỗi chặn) |
| `studio comments <ws>/<p> [--status open] [--frame S07]` | Liệt kê góp ý |
| `studio reply <ws>/<p> <id> "nội dung" [--fixed|--wontfix "lý do"]` | Trả lời, đánh dấu |
| `studio review start <ws>/<p> --frames S01,S07` | Mở vòng review mới |
| `studio review submit <ws>/<p> --frame S07 --file review.json` | Ghi kết quả reviewer (kiểm schema) |
| `studio review snapshot <ws>/<p>` | Chụp chốt ảnh vòng |
| `studio export static <ws>/<p>` | Gói tĩnh |
| `studio export figma-plan <ws>/<p>` | figma-plan.json |
| `studio doctor` | Kiểm Node, Playwright, quyền thư mục, cổng, font thiếu glyph |
| `studio service install|uninstall` | Cài/gỡ launchd để server tự chạy khi đăng nhập |

## 7. MCP server

- `packages/mcp`, chạy stdio, đăng ký trong Claude Code bằng `claude mcp add design-studio -- studio mcp`.
- Công cụ, mỗi cái là một lệnh CLI: `studio_list_projects`, `studio_create_project`, `studio_create_screen`, `studio_build_tokens`, `studio_check`, `studio_snapshot` (trả đường dẫn file, **không trả base64**, để agent `Read` ảnh và đỡ tốn context), `studio_set_status`, `studio_list_comments`, `studio_reply_comment`, `studio_review_start`, `studio_review_submit`, `studio_export_figma_plan`.
- Kết quả là JSON gọn: lỗi kiểm có mã luật, `node`, giá trị đo, giá trị mong đợi, gợi ý sửa.

## 8. Gói tĩnh và PWA

- `studio export static` ra `exports/static/<ngày>/`: bản build web ở chế độ chỉ đọc, frame và ảnh chụp, comment và review nhúng dạng `studio-data.js` (để mở được bằng `file://`). Đăng lên bất cứ đâu, hoặc làm Artifact.
- PWA: `manifest.webmanifest` (tên, icon 512/192/maskable, `display: standalone`), service worker chỉ cache vỏ app. Người dùng cài bằng Chrome (Cài đặt ứng dụng) hoặc Safari (Thêm vào Dock).
- `studio service install` ghi `~/Library/LaunchAgents/com.designstudio.server.plist` (`RunAtLoad`, `KeepAlive`), log ở `$STUDIO_HOME/.logs/`.
- Electron (mốc M6, tuỳ chọn): cửa sổ trỏ vào `http://127.0.0.1:4317`, tự khởi động server, menu macOS chuẩn, `⌘W`/`⌘Q`, nhớ kích thước cửa sổ.

## 9. Bảo mật và an toàn dữ liệu

- Server chỉ nghe `127.0.0.1`. Chế độ LAN (mốc M4, xem trên điện thoại) phải bật bằng tay, sinh token ngẫu nhiên, hiện QR, tự tắt sau 2 giờ.
- Frame chạy ở origin riêng có CSP; cha luôn kiểm `event.origin`.
- Studio không xoá file của agent. Lưu trữ project chỉ đổi `status`. Xoá project là lệnh CLI riêng có xác nhận, chuyển thư mục vào Thùng rác của macOS.
- Ghi JSON nguyên tử (file tạm + đổi tên).

## 10. Kiểm thử

| Tầng | Nội dung |
|---|---|
| Unit (Vitest) | Toán camera, tính bố cục canvas, build token, từng luật kiểm với HTML mẫu đạt/không đạt, neo comment, tính phiên bản |
| Contract | Mọi file trong `fixtures/` qua schema; migration giữa các `schemaVersion` |
| Tích hợp | Server + watcher: sửa file → nhận `frame.changed` → ảnh chụp mới → kết quả kiểm |
| E2E (Playwright Test) | US trong 01-product.md. Cử chỉ: Chromium dùng `page.mouse.wheel` + `Control` cho logic camera và CDP `Input.synthesizePinchGesture` (nguồn chuột) để kiểm trang không bị zoom (`visualViewport.scale` giữ 1); WebKit của Playwright chỉ có `GestureEvent` nên test bằng sự kiện `gesture*` tổng hợp, Safari thật kiểm bằng checklist tay. Cùng comment, prototype, review so sánh |
| Hiệu năng | `fixtures/perf-project` 60 frame: pan/zoom 2,5 s đo bằng delta giữa các `requestAnimationFrame` (hàm đo ở `e2e/support/frame-timing.ts`), p95 ≤ 1,5 lần chu kỳ rảnh và khung rớt (> 2 chu kỳ) ≤ 5%; chạy Chrome có giao diện (`PERF_CHROME=1`) cho số liệu thật, đối chứng CDP Tracing khi cần; mở project < 1.5 s khi đã có cache |
| Hồi quy giao diện Studio | Ảnh chụp chuẩn của trang chủ, canvas, từng panel ở sáng/tối; so bằng pixelmatch, ngưỡng 0.1% |
