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
  - `z < 0.35`: `<img>` ảnh chụp. Mức ảnh chọn theo `z × devicePixelRatio` của camera đã đứng yên: ≤ 0.25 dùng 0.25×, ≤ 1 dùng 1×, cao hơn dùng 2× (`imageLevel` trong `lod.ts`). 2× là PNG chụp gốc; 1× và 0.25× là WebP sinh từ ảnh 2× bằng sharp, kích thước `round(rộng × tỉ lệ)` × `round(cao × tỉ lệ)`.
  - `z ≥ 0.35`: `<iframe>` thật cho frame trong vùng nhìn, ưu tiên gần tâm.
- Giữ iframe theo LRU (hàm thuần `chooseModes` trong `lod.ts`, có `previous` và trả `live` theo thứ tự cũ nhất trước):
  - Frame vừa ra khỏi vùng nhìn vẫn giữ iframe nếu tổng iframe sống chưa quá 8. Nhờ vậy pan ra rồi về trong giới hạn thì iframe không nạp lại.
  - Vượt 8 thì bỏ iframe dùng lâu nhất, ưu tiên frame ngoài vùng nhìn, rồi frame xa tâm nhất. Dưới 35% thì bỏ hết iframe.
  - Không bao giờ quá 8 iframe sống; pan đi rồi về cùng chỗ thì tập iframe không đổi.
- Đổi ảnh sang iframe: tạo iframe ẩn chồng đúng vị trí và đúng kích thước, chờ runtime báo `ready` (font và ảnh đã tải), rồi mới hiện và gỡ ảnh. Đổi iframe về ảnh: giữ iframe cho tới khi ảnh đã `decode()` xong rồi thêm một rAF mới gỡ. Đổi mức ảnh, phiên bản hay theme cũng giữ ảnh cũ tới khi ảnh mới decode xong. Không nhấp nháy, không có khung nào `frame-slot` rỗng; ảnh và iframe lệch ≤ 0.5 px mỗi cạnh ở zoom 100%.
- Camera bay (N, ⇧N, vừa frame, ⇧1, ⇧2, bấm thread) kéo dài `--dur-camera` (240 ms). `prefers-reduced-motion: reduce` đưa token về 0 nên camera tới đích ở rAF kế tiếp.
- Mục tiêu: 60 fps khi pan/zoom với `fixtures/perf-project` (60 frame) trên MacBook M1, Chrome mới nhất. Đo bằng delta giữa các `requestAnimationFrame` trong Playwright (mục 10).

### 3.4 Sự kiện qua iframe

- Chế độ Xem (V): lớp chắn trong suốt phủ mọi iframe (iframe `pointer-events: none`), canvas nhận hết sự kiện.
- Chế độ Inspect (I) và Góp ý (C): iframe đã `ready` nhận con trỏ. Runtime bắt `wheel` (cả `ctrlKey`), `gesturestart/change/end` và `keydown/keyup` (listener capture, `passive: false`), gọi `preventDefault()` rồi gửi về cửa sổ cha bằng `postMessage` kèm toạ độ đã đổi sang toạ độ cửa sổ cha (`frameToWindow` trong `forward.ts`). Camera xử lý các sự kiện chuyển tiếp qua cùng một đường với sự kiện thật trên canvas (`createCameraGestures`). Phím đang gõ trong ô nhập thì runtime để yên, trừ tổ hợp ⌘/Ctrl.
- Phím chuyển tiếp được dispatch thành `KeyboardEvent` trên phần tử canvas nên mọi phím tắt (V/I/C, N, ⌘\, ⌥ để đo, Esc) chạy cả khi focus đang ở trong iframe.
- Cú chụm đang diễn ra giữ lớp chắn (`is-shielded`) tới `gestureend` hoặc 200 ms không có sự kiện, để zoom gốc của trình duyệt không chen vào khi con trỏ đi ra/vào iframe giữa chừng. Wheel kèm Control tính là một sự kiện của cú chụm.
- Ở Inspect và Góp ý, bấm vào frame đang hiện ảnh thì camera bay vừa frame đó để frame thành iframe.
- Esc theo thứ tự: đóng ô soạn hoặc popover, bỏ chọn phần tử, về chế độ Xem, bỏ chọn frame (`escapeAction` trong `modes.ts`).

## 4. Phục vụ frame và runtime

- Frame được phục vụ ở **origin riêng** `http://127.0.0.1:4318/<workspace>/<project>/...`, khác cổng với app (4317). Chính sách bảo mật nội dung (CSP) cho frame: `default-src 'self'; img-src 'self' data:; font-src 'self'; style-src 'self' 'unsafe-inline'`. CSP đồng thời ép luật "không tài nguyên từ mạng".
- Khi trả HTML của frame, server chèn trước `</body>`: `<script src="/__studio/runtime.js" data-frame="S07" data-mode="canvas"></script>`. File nguồn không chứa script này.
- iframe: `sandbox="allow-scripts allow-same-origin"` (same-origin ở đây là với origin 4318, không phải app).
- Runtime (`packages/frame-runtime`, bundle < 15 KB nén, hiện khoảng 3,3 KB gzip, không có zod; test kích thước ở `runtime-size.test.ts`) làm:
  - báo `ready` khi `document.fonts.ready` và mọi ảnh đã tải;
  - hit-test theo `data-node` gần nhất, gửi hộp (rect) và style tính sẵn (kèm `data-role`, `data-nav`) cho cha vẽ overlay;
  - tra token ngược: đọc custom property khai báo trong stylesheet đã nạp, lấy giá trị tính được cho `data-theme` hiện tại, chuẩn hoá màu về hex rồi map giá trị → tên biến (hai biến trùng giá trị thì ưu tiên biến khai báo trong khối `[data-theme]`). Bảng dựng lại khi nhận `set-theme`; đang chọn phần tử thì runtime gửi lại `inspect` với hex và token mới;
  - giải neo comment: `node` → rect; không có thì tìm theo `textQuote`;
  - prototype: bắt click trên `[data-nav]`, báo cha chuyển màn (ở Inspect và Góp ý thì chặn click thật của trang);
  - chuyển tiếp wheel/gesture/phím (mục 3.4);
  - báo lỗi JS, ảnh hỏng, font thiếu.
- Giao thức `postMessage` có kiểu trong `packages/contract/src/runtime-messages.ts` (`RUNTIME_PROTOCOL_VERSION = 1`). Cha chỉ nhận tin qua `acceptRuntimeMessage`: đúng `event.origin` (cổng 4318), đúng `contentWindow` của iframe, đúng `source` và `version`; runtime nhận tin từ cha qua `acceptAppMessage` (đúng cửa sổ cha, đúng origin của app, đúng `version`). Runtime chỉ gắn handler khi frame nằm trong iframe.
- Tin runtime → app:

| `type` | Dữ liệu | Khi nào |
|---|---|---|
| `ready` | | Font và ảnh đã tải |
| `error` | `message` | Lỗi JS, ảnh hỏng, font thiếu |
| `hover` | `target`: hộp node hoặc `null` | Con trỏ đổi node ở Inspect/Góp ý; `null` khi rời iframe |
| `select` | `target`: thông tin node (rect, chữ, style, token, `role`, `nav`) | Bấm ở Inspect |
| `inspect` | `target` | Trả lời `inspect-node`, `select-relative`, `set-theme` khi đang chọn |
| `anchor-hit` | `point` trong frame, `target` node gần nhất | Bấm ở Góp ý |
| `anchors-resolved` | `results[]`: `id`, `byNode`, `byText` | Trả lời `resolve-anchors` |
| `wheel` | `deltaX/Y`, `deltaMode`, toạ độ cửa sổ cha, phím bổ trợ | Wheel (cả Control) ở Inspect/Góp ý |
| `gesture` | `phase` (`start`/`change`/`end`), `scale`, `rotation`, toạ độ | `gesture*` của Safari |
| `key` | `phase` (`down`/`up`), `key`, `code`, `repeat`, phím bổ trợ | Phím trong iframe |

- Tin app → runtime: `set-theme`, `set-mode`, `inspect-node`, `select-relative` (`parent`, `child`, `prev`, `next`, bỏ qua phần tử không có `data-node`), `resolve-anchors`, `clear`.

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
- Việc của mỗi lần render một frame: tải với `deviceScaleFactor: 2` đúng kích thước thiết bị → chờ runtime `ready` → chụp PNG → sinh mức ảnh 0.25×, 1× (WebP, sharp) → thu bản đồ node ngay trong page → chạy checks trên cùng page → ghi `.studio/snapshots/<frame>/<version>/<theme>@{2x,1x,0.25x}`, `.studio/nodes/<frame>/<version>/<theme>.json` và `.studio/checks/<frame>/<version>/<theme>.json`. Mỗi (phiên bản, theme) chụp riêng; project có `themes: ["light","dark"]` thì mỗi frame có hai ảnh.
- Bản đồ node (`FrameNodes` trong `packages/contract/src/nodes.ts`): rect (toạ độ frame, px) và chữ của mọi phần tử `data-node`. Chữ đã gộp khoảng trắng và cắt ≤ 200 ký tự, không cắt giữa cặp surrogate. Id trùng thì lấy cái đầu; id sai dạng `NodeId` bị bỏ. Thu sau khi chụp ảnh và trước khi chạy checks, nên khớp với ảnh. Server dùng bản đồ này để giải neo comment khi frame chưa có iframe (`pins` trong `GET comments`).
- Mỗi job là một cặp (phiên bản, theme) với context và page riêng (một page một theme; hai theme của một frame chạy song song, không đổi `data-theme` trên cùng page). Luật màu (`colorDependent`: C-A11Y-01, C-A11Y-02, C-TOK-01, C-TOK-07) chạy ở mọi theme; các luật còn lại chỉ chạy ở theme đầu của `project.themes`, nên cùng một lỗi không bị báo hai lần. Mỗi finding mang `theme`.
- Khoá cache kiểm: kết quả ghi kèm `inputs`, là băm của `fixtures.json`, `glossary.json`, `SOURCES.json`, danh sách frame (id và file), `states` của màn, cộng `themes` và `contentLanguage` của `project.json`. Kết quả hết hiệu lực khi phiên bản của frame hoặc khoá này đổi (kể cả sau khi khởi động lại server); file kết quả cũ không có `inputs` coi như hết hiệu lực. Sửa `waivers` hay `status` trong `screen.json` không tạo job render: `waived` và `counts` tính lúc đọc.
- Kết quả theo (phiên bản, theme); đã có đủ ba mức ảnh, `checks` và `nodes` thì không render lại (kể cả sau khi khởi động lại server với cùng `STUDIO_HOME`; lần quét đầu không phát `frame.snapshot`). Hàng đợi ưu tiên frame đang xem ở theme đang xem. Frame treo, ném lỗi hay thiếu file chỉ ra bản ghi lỗi `{code, file, message}` của riêng frame đó, pool vẫn chạy.
- Mục tiêu: frame đổi → iframe đang mở cập nhật ≤ 500 ms; ảnh chụp và kết quả kiểm ≤ 3 s. Số đo p95 của từng bước ở `PR_NOTES.md` mục 10; `scripts/bench-checks.mjs` chạy lại được.
- `snap` (CLI) đi qua cùng hàng đợi và renderer: luôn vẽ lại, kèm ảnh PNG 1× (`png1x`) ngoài 2×; không ghi vào `.studio/snapshots`.

### 5.3 API REST (cổng 4317, chỉ `127.0.0.1`)

| Method | Đường dẫn | Việc |
|---|---|---|
| GET | `/api/workspaces` | Danh sách workspace kèm số project |
| POST | `/api/workspaces` | Tạo workspace |
| GET | `/api/workspaces/:ws/projects` | Project kèm tóm tắt (số màn, góp ý mở, lỗi chặn, cập nhật). `blockingErrors` là tổng lỗi Chặn chưa miễn trừ **gộp mọi theme** của project (chỉ tính kết quả còn hiệu lực) |
| POST | `/api/workspaces/:ws/projects` | Tạo project theo khuôn mẫu |
| PATCH | `/api/projects/:ws/:p` | Đổi tên, ảnh bìa, lưu trữ |
| GET | `/api/projects/:ws/:p/canvas[?theme=]` | Page, section, frame và vị trí đã tính; không có `theme` thì theo theme đầu của `project.themes` (cùng quy tắc với `checks`) |
| GET | `/api/projects/:ws/:p/frames/:id/checks[?theme=]` | Kết quả kiểm của phiên bản hiện tại, finding đã miễn trừ có `waived`; không có `theme` thì theo theme đầu của `project.themes` |
| GET | `/api/projects/:ws/:p/checks` | Kết quả kiểm cả project: mọi frame × mọi theme, mỗi mục `pending` \| `ready` \| `error` kèm đếm Chặn/Nên sửa/Gợi ý chưa miễn trừ |
| POST | `/api/projects/:ws/:p/frames/:id/status` | Body `{ status }`. Đổi trạng thái màn, kiểm cổng chặn khi sang `in-review`. Trả `{ frame, status, updatedAt }` |
| POST | `/api/projects/:ws/:p/frames/:id/waivers` | Body `{ rule, node, reason }`. Thêm miễn trừ, trả 201 kèm bản ghi `{ rule, frame, node, reason, by, at }` |
| POST | `/api/projects/:ws/:p/frames/:id/checks/run[?theme=]` | Cho CLI: chạy kiểm bằng renderer của server; không có `theme` thì chạy mọi theme |
| POST | `/api/projects/:ws/:p/frames/:id/snap[?theme=]` | Cho CLI: chụp PNG 1× và 2× (base64) bằng renderer của server; không có `theme` thì theme đầu |
| GET | `/api/projects/:ws/:p/comments[?theme=]` | `{ comments: Comment[], pins: Record<id, { point, via, changed, pending }> }`; `pins` là vị trí ghim đã giải neo trên bản đồ node của phiên bản hiện tại (`pending: true` là chưa có bản đồ, dùng `framePoint`) |
| POST | `/api/projects/:ws/:p/comments` | Tạo thread. Body `{ frame, anchor: { node, offset, framePoint, textQuote? }, body }`; server đặt `id` (ULID), `frameVersion` hiện tại, `status: open`, `createdBy` và tin đầu kind `human` |
| POST | `/api/projects/:ws/:p/comments/:id/messages` | Trả lời. Body `{ body }` |
| PATCH | `/api/projects/:ws/:p/comments/:id` | Đổi trạng thái. Body `{ status, reason? }`; `wontfix` bắt buộc có `reason` (thành một tin), chỉ human đặt `closed` |
| GET | `/api/projects/:ws/:p/checks/project-wide` | Kết quả gần nhất của luật xuyên màn C-XF-01 đến C-XF-04 (docs/05 mục 1.8), chạy ở theme đầu: `{ project, theme, ranAt, findings[{ rule, severity, frames[], node?, message, measured?, expected? }], counts, errors? }`. Frame thiếu file số đo (`.studio/facts/<frame>/<version>/<theme>.json`) được vẽ lại ở theme đầu |
| GET | `/api/projects/:ws/:p/reviews` | `{ project, rounds[] }` theo số vòng tăng dần; mỗi vòng `{ round, status, startedAt, rules, frames[] }`, mỗi frame `{ frame, review, fixes, snapshots[{ version, themes }] }`. `review.verdict` tính lại lúc đọc (`computeVerdict`: PASS khi mọi điểm ≥ 4 và không còn blocker `open`); chưa nộp thì `review: null`. File sai schema giữ bản hợp lệ gần nhất và phát `project.error` |
| POST | `/api/projects/:ws/:p/reviews/start` | Cho CLI. Body `{ frames }`. Mở vòng `round-NN` mới (NN lớn nhất + 1, lấy `rules` của vòng trước, đóng vòng còn `open`). Màn chưa `in-review` thì 409 `REVIEW_NOT_READY` kèm `frames[{ frame, status }]`, không ghi file |
| POST | `/api/projects/:ws/:p/reviews/submit` | Cho CLI. Body `{ frame, round?, review }`. Kiểm `ReviewFrameSchema`, ghi verdict đã tính lại, trả `verdictAdjusted`. Bỏ `round` là vòng `open` mới nhất |
| POST | `/api/projects/:ws/:p/reviews/snapshot` | Cho CLI. Body `{ round? }`. Chép ảnh 2× mọi theme vào `reviews/round-NN/snapshots/<frame>/<version>/<theme>@2x.png` (chưa có thì chụp); frame lỗi nằm trong `errors`, ảnh khác vẫn ghi |
| GET | `/api/projects/:ws/:p/compare?frame=S07&a=<ver>&b=<ver>[&theme=][&scheme=light\|dark]` | So hai ảnh 2× bằng pixelmatch (threshold 0.1): `{ project, frame, a, b, theme, width, height, changedPixels, totalPixels, percent, diffUrl }`. Ảnh tìm ở ảnh chốt của các vòng (mới trước) rồi tới `.studio/snapshots`; khác kích thước thì đệm về khung lớn hơn, phần thừa tính là khác. `scheme` chọn màu tô `color.diff-fill` theo theme Studio |
| GET | `/api/projects/:ws/:p/compare/diff?…` | Ảnh diff PNG nền trong suốt (cùng query với `compare`), cache ở `.studio/compare/<frame>/<a>-<b>/<theme>@<scheme>.png`, chưa có thì so ngay |
| GET | `/api/projects/:ws/:p/compare/image?frame&version[&theme]` | Ảnh 2× của một phiên bản (cùng thứ tự tìm với `compare`) cho kiểu Cạnh nhau và Thanh trượt |
| GET | `/api/lan` | Trạng thái chế độ LAN: `{ enabled: false }` hoặc `{ enabled: true, project, host, url, qrSvg, expiresAt }`, kèm `addresses` (các IP LAN chọn được, tốt nhất trước) để hộp thoại cho chọn khi có nhiều IP |
| POST | `/api/lan` | Body `{ project: '<ws>/<p>', host? }`. Bật LAN cho project trên `host` (bỏ thì IP tốt nhất), cấp token mới và thu hồi phiên cũ. Phản hồi `{ enabled, project, host, url, qrSvg, expiresAt }`, `url = http://<ip>:<port>/m/<ws>/<p>?t=<token>`, `qrSvg` là QR của `url` sinh ở server bằng lean-qr (đen trên trắng, vùng trống 4 ô). 404 `PROJECT_NOT_FOUND`; 400 `LAN_HOST_INVALID` khi `host` không thuộc `addresses` hay `STUDIO_LAN_HOST`; 503 `LAN_NO_NETWORK` khi không tìm được IP LAN hoặc không mở được listener |
| DELETE | `/api/lan` | Tắt LAN: gửi `lan.closed { reason: 'off' }` cho WS LAN rồi cắt, đóng listener, huỷ hẹn giờ, thu hồi token và mọi cookie phiên |
| GET | `/snapshots/:ws/:p/:frame/:version/:level[?theme=]` | Ảnh chụp (cùng quy tắc `theme` mặc định) |
| POST | `/api/projects/:ws/:p/exports/static` · `/figma-plan` | Xuất |

Cổng chặn (`status`): sang `in-review` thì xét mọi frame của màn (index và từng state) × mọi theme của project; còn lỗi Chặn chưa miễn trừ, hoặc frame chưa kiểm được (lỗi render), thì trả 409 `GATE_BLOCKED` với body `{ statusCode, code, message, counts, blocking[] }` (`counts` theo theme, `blocking[]` gồm `frame`, `rule`, `theme`, `node?`, `message`) và `screen.json` không đổi. Frame chưa có kết quả được kiểm trước khi quyết. Miễn trừ khớp theo (`rule`, `frame`, `node`) và áp cho mọi theme; vi phạm không có `node` khớp node gốc của frame (`S07@het-gio` → `S07`). Các chuyển trạng thái khác không kiểm gì. Chỉ human đặt `approved`: client khai mình là agent bằng header `X-Studio-Actor: agent[:<tên>]` (CLI gửi `agent:cli`), agent đặt `approved` thì 403 `STATUS_FORBIDDEN`. Đổi trạng thái và thêm miễn trừ ghi `screen.json` nguyên tử, xếp hàng theo file, phát `project.updated` đúng một lần.

Lỗi của status và waivers: 404 (`FRAME_NOT_FOUND`), 400 (`REASON_REQUIRED`, body sai schema), 403 (`STATUS_FORBIDDEN`), 409 (`GATE_BLOCKED`).

Lỗi của reviews và compare: 404 (`FRAME_NOT_FOUND`, `ROUND_NOT_FOUND`, `SNAPSHOT_NOT_FOUND`), 400 (`REVIEW_INVALID` kèm `issues[{ path, message }]`, `INVALID_THEME`), 409 (`ROUND_CLOSED`, `REVIEW_NOT_READY`). Mọi lần ghi trong `reviews/` là ghi nguyên tử, xếp hàng theo project.

Listener LAN (chỉ khi bật, mục 9) chỉ có GET/HEAD; method khác 405, đường dẫn khác 404, `Host` khác `<IP LAN>:<cổng>` thì 403 `HOST_NOT_ALLOWED`. Cổng app:
- `/m/:ws/:p?t=<token>`: token đúng thì đặt cookie phiên `studio_lan=<id>; HttpOnly; SameSite=Lax; Path=/` (không Secure) rồi 303 về `/m/:ws/:p`. Thiếu hay sai `t` thì 401 kèm trang HTML tiếng Việt (Link không hợp lệ, hay Link đã hết hạn khi token đã thu hồi). Trang này tự chứa CSS vì mọi asset đều cần cookie.
- `/m/:ws/:p` có cookie: vỏ app (không chứa dữ liệu). `/api/lan/prototype` (`{ project, startFrame, frames, flows, expiresAt, frameBase }`), asset của web build và WS `/api/lan/events` (mục 5.4) đều cần cookie.
Cổng frame: `/__lan/:ws/:p/<screens|system|assets>/…` và runtime, cũng cần cookie (cookie không phân biệt cổng). Không có cookie hợp lệ thì 401 `LAN_TOKEN_INVALID`, phiên hết hạn hay đã thu hồi thì 401 `LAN_LINK_EXPIRED`; đường dẫn của project khác 403 `LAN_PROJECT_FORBIDDEN`.

**`$STUDIO_HOME/server.json`**: `main.ts` ghi `{ pid, port, framePort, startedAt }` sau khi cả hai cổng đã nghe và xoá khi tắt (chỉ xoá nếu file còn là của pid này). CLI đọc file này để biết có server đang chạy hay không (mục 6).

Mọi lần ghi comment dùng ghi nguyên tử (file tạm rồi đổi tên), xếp hàng theo từng comment và đọc bản hiện tại từ đĩa trước khi ghi, nên không đè lên lần agent sửa tay. Lỗi: 404 (`COMMENT_NOT_FOUND`), 403 (`COMMENT_FORBIDDEN`), 400 (`REASON_REQUIRED`, body sai schema).

`GET /snapshots/...` trả `image/png` cho mức 2× và `image/webp` cho 1× và 0.25×.

### 5.4 Sự kiện WebSocket

`project.created`, `project.updated`, `project.error`, `frame.changed { id, version }`, `frame.snapshot { id, version, theme, levels: ["2x","1x","0.25x"] }`, `frame.checks { id, version, counts }`, `comment.created { project, id }`, `comment.updated { project, id }`, `review.updated { project, round }`, `server.busy { queue }`. Client → server: `viewport.visible { frames, project?, theme? }`. `project` bỏ trống thì áp cho mọi project có frame đó; `theme` bỏ trống thì giữ theme đang xem, và nếu chưa từng gửi thì dùng theme đầu tiên của `project.themes`.

Mọi tin nhắn có dạng `{ event, data }`; `data` của sự kiện về frame mang thêm `project` (`<ws>/<slug>`) và `theme`. Sự kiện `frame.error { project, id, version, theme, code, file, message }` báo frame render lỗi (chỉ frame đó). Event lạ hoặc chuỗi không phải JSON bị bỏ qua, kết nối vẫn mở.

`comment.*` chỉ phát đúng một lần cho mỗi thay đổi hợp lệ của file comment, dù thay đổi đến từ API hay do agent sửa tay (watcher): core đọc lại file, so với bản trong index rồi mới phát `created` (chưa có trong index) hoặc `updated`. File sai schema giữ bản hợp lệ gần nhất và phát `project.error`. Client nạp lại danh sách comment khi nhận `comment.*` hoặc `frame.snapshot`.

`review.updated` phát khi một file trong `reviews/round-NN/` đổi (`round.json` hay `frames/*.json`, kể cả agent sửa tay), mỗi vòng một sự kiện; ảnh chốt trong `snapshots/` không phát và không làm frame vẽ lại. Ghi qua core (CLI, REST) nạp lại index ngay nên `GET reviews` ngay sau lệnh đã thấy bản mới. Client nạp lại `GET reviews` khi nhận sự kiện này hoặc khi kết nối lại.

WS LAN `/api/lan/events` (cổng app LAN, upgrade cần cookie phiên, `Origin` nếu có phải là origin LAN của app): tin dạng `{ type, ... }` (`LanSocketMessage` trong `packages/contract/src/api.ts`).
- `frame.changed { frame, version }` và `project.updated`: chỉ chuyển tiếp sự kiện của đúng project trong phiên. Trang điện thoại nạp lại iframe khi frame đổi là màn đang xem (hoặc khi cả project đổi), giữ nguyên màn và lịch sử.
- `lan.closed { reason: 'off' | 'expired' }`: gửi ngay trước khi server cắt mọi client (bấm Tắt hay bật lại là `off`, hết hạn là `expired`), rồi xoá mọi cookie phiên. Trang điện thoại nhận tin này thì chuyển sang màn hết hạn.
Mất kết nối mà không có `lan.closed` (khoá màn hình, đổi Wi-Fi) thì trang mở lại WS sau 2 s; trang vẫn hỏi lại `/api/lan/prototype` mỗi 30 s và khi hiện lại (`visibilitychange`), và tự hết hạn theo `expiresAt`. Desktop tự đếm ngược theo `expiresAt` của `GET /api/lan` và về trạng thái tắt khi về 0.

Client tự kết nối lại với lùi dần 0.5 s → 8 s; kết nối lại xong thì tải lại phần dữ liệu thay đổi theo `sinceVersion`.

## 6. CLI `studio`

- Chạy được **khi server tắt**: CLI dùng thẳng `packages/core`, `renderer`, `checks`, `tokens`, không kéo theo NestJS. Server bật thì `check` (cả `--project-wide`), `snap`, `status` và `review *` đi qua REST, dùng chung renderer của server để không mở thêm Chromium.
- Phát hiện server: đọc `$STUDIO_HOME/server.json`; chỉ dùng khi `pid` còn sống và server trả lời trong 500 ms. File cũ (pid đã chết), cổng không ai nghe, server không trả lời hay `server.json` hỏng thì CLI chạy cục bộ. `tokens build` luôn chạy cục bộ.
- Mọi lệnh có `--json`: kết quả ra stdout, lỗi là JSON ra stderr. Mã thoát: `0` ổn, `1` sai cú pháp, `2` còn lỗi chặn (JSON kèm `counts` và `findings`), `3` không tìm thấy, `4` dữ liệu không hợp lệ.
- CLI là agent: `studio status … approved` và mọi cách agent đặt `approved` ra mã `4`.
- Tham chiếu project dạng `<workspace>/<project>`; trong thư mục project thì bỏ qua được.

| Lệnh | Việc |
|---|---|
| `studio workspace create <slug> --name` | Tạo workspace |
| `studio project create <ws>/<slug> --name --platform android --device android-medium --lang vi` | Tạo project theo khuôn mẫu (có sẵn base.css, khung thiết bị, tokens mẫu, .gitignore) |
| `studio screen create <ws>/<p> S07 --name "Làm bài thi" --section theory [--state het-gio:"Hết giờ"]` | Sinh thư mục màn và file mẫu |
| `studio tokens build <ws>/<p>` | DTCG → tokens.css, tokens.contrast.json. In `{ project, themes, files: { css, contrast } }`; token sai schema ra mã 4 kèm `issues[{ path, message }]` và hai file giữ nguyên |
| `studio check <ws>/<p> [--frame S07[@state]] [--theme light]` | Chạy bộ kiểm; mặc định mọi frame và mọi theme. In `{ project, findings[], counts }`; mã 2 khi còn lỗi Chặn chưa miễn trừ. `--changed` chưa làm |
| `studio check <ws>/<p> --project-wide` | Luật xuyên màn C-XF-01 đến C-XF-04 (docs/05 mục 1.8) trên mọi frame trừ Design System, ở theme đầu, đọc thêm `flows.json`. In `{ project, findings[{ rule, severity, frames[], node?, message, measured?, expected? }], counts, errors? }`; mã 2 khi có C-XF-01 (mức Chặn) hoặc có frame không đo được; đi cùng `--frame` hay `--theme` thì mã 1. Server bật thì gọi `GET …/checks/project-wide` |
| `studio snap <ws>/<p> --frame S07 [--theme light] [--out dir]` | Ảnh PNG 1× và 2× cho từng theme, ghi vào `--out` (mặc định `<project>/.studio/snap/<frame>`) với tên `<frame>.<theme>.<1x\|2x>.png`. In `{ frame, version, images: [{ theme, scale, width, height, path }] }`, không có base64. `--full` chưa làm |
| `studio status <ws>/<p> S07 in-review` | Đổi trạng thái; sang `in-review` bị chặn (mã 2) nếu còn lỗi Chặn chưa miễn trừ ở bất kỳ frame hay theme nào của màn |
| `studio comments <ws>/<p> [--status open] [--frame S07]` | Liệt kê góp ý |
| `studio reply <ws>/<p> <id> "nội dung" [--fixed|--wontfix "lý do"]` | Trả lời, đánh dấu |
| `studio review start <ws>/<p> --frames S03,S07,S07@het-gio` | Mở vòng `reviews/round-NN` mới, lấy `rules` của vòng trước và đóng vòng đang mở. Mọi màn phải ở `in-review`, không thì mã 4 `REVIEW_NOT_READY` kèm `frames[{ frame, status }]` và không ghi gì; frame không có thì mã 3. In `{ project, round, closed[], path }` |
| `studio review submit <ws>/<p> --frame S07 --file review.json [--round N]` | Ghi kết quả reviewer vào `frames/<frame>.json`: kiểm `ReviewFrameSchema` (lỗi mã 4 `REVIEW_INVALID` kèm `issues[]`), ghi verdict đã tính lại. Bỏ `--round` là vòng mở mới nhất; vòng đã đóng mã 4 `ROUND_CLOSED`, không có mã 3. In `{ project, round, frame, verdict, verdictAdjusted, path }` |
| `studio review snapshot <ws>/<p> [--round N]` | Chép ảnh 2× mọi theme của các frame trong vòng vào `reviews/round-NN/snapshots/` (chưa có thì chụp), để so sánh vẫn chạy sau khi xoá `.studio`. In `{ project, round, images[], errors[] }`; có ảnh không chụp được thì mã 4 |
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

- Server chỉ nghe `127.0.0.1`. Chế độ LAN (xem prototype trên điện thoại, đã làm ở M4) phải bật bằng tay từ nút Chia sẻ, mỗi lần cho một project:
  - Khi bật, server mở thêm hai listener nghe **đúng IP LAN** (không bao giờ `0.0.0.0`/`::`), cùng số cổng với app chính: app 4317 và frame 4318. Tắt (bấm Tắt, hết 2 giờ, hay dừng server) thì đóng cả hai và cắt mọi kết nối đang mở.
  - Chọn IP: chỉ IPv4 RFC 1918 không internal; bỏ `utun`, `awdl`, `llw`, `bridge`, `vmnet`, `anpi`, 169.254/16 và 100.64/10; ưu tiên interface của route mặc định, rồi `en0`, rồi theo tên. `STUDIO_LAN_HOST` ghi đè. Không có IP nào thì 503 `LAN_NO_NETWORK`.
  - Token 32 byte ngẫu nhiên (base64url), chỉ giữ một phiên: bật lại cấp token mới và thu hồi token cũ (token cũ ra `LAN_LINK_EXPIRED`). Server chỉ giữ băm SHA-256 của token và so bằng `timingSafeEqual`. Thời hạn mặc định 2 giờ, chỉnh được qua `LanOptions.ttlMs` (test).
  - Token chỉ nằm trong query ở lần mở đầu: `/m/<ws>/<p>?t=` đổi token sang cookie phiên `HttpOnly; SameSite=Lax; Path=/` (không Secure vì là `http://<IP>`) rồi 303 về URL không còn `t`. Id phiên là 32 byte ngẫu nhiên, server giữ băm trong một Set ở bộ nhớ; xoá Set (tắt, hết hạn, bật lại) là thu hồi ngay. Mỗi request (cả cổng frame và WS upgrade) kiểm cookie và `expiresAt`, phòng khi hẹn giờ lỡ.
  - Listener LAN chỉ đọc: GET/HEAD, allowlist đường dẫn (mục 5.3), kiểm `Host` chống DNS rebinding; WS chỉ có `/api/lan/events`. Cổng frame chỉ phục vụ `screens/`, `system/`, `assets/` của đúng project trong phiên; comment, review, `docs/`, `data/` và `exports/` không ra LAN. Frame giữ CSP như trên desktop; log che token (`redactUrl`).
  - Desktop hiện link và QR (SVG do server sinh bằng lean-qr), ô chọn IP khi máy có nhiều IP, đếm ngược và chỉ báo LAN trên thanh trên. Điện thoại mở `/m/<ws>/<p>?t=`: vỏ app ở cổng 4317 LAN, frame trong iframe rộng 100% bề rộng thiết bị (1:1, không thu phóng) ở cổng 4318 LAN, chạm `data-nav` để chuyển màn, đổi theme app, tự nạp lại khi file đổi, màn hết hạn khi nhận `lan.closed`.
  - So với research r6 phương án B: đã có cookie phiên, WS LAN với `lan.closed` và QR SVG ở server. Còn lệch: hai listener LAN vẫn là `http.createServer` thuần với allowlist của PR #5 (gần phương án C), không phải hai NestFactory; WS LAN dùng thẳng gói `ws` và nhận sự kiện qua `core.on`. Trang chạy trên `http://<IP>` không phải secure context (không clipboard, service worker, `crypto.subtle`); prototype chỉ đọc không cần mấy thứ này.
- Frame chạy ở origin riêng có CSP; cha luôn kiểm `event.origin`.
- Studio không xoá file của agent. Lưu trữ project chỉ đổi `status`. Xoá project là lệnh CLI riêng có xác nhận, chuyển thư mục vào Thùng rác của macOS.
- Ghi JSON nguyên tử (file tạm + đổi tên).

## 10. Kiểm thử

| Tầng | Nội dung |
|---|---|
| Unit (Vitest) | Toán camera, tính bố cục canvas, build token, từng luật kiểm với HTML mẫu đạt/không đạt, neo comment, tính phiên bản |
| Contract | Mọi file trong `fixtures/` qua schema; migration giữa các `schemaVersion` |
| Tích hợp | Server + watcher: sửa file → nhận `frame.changed` → ảnh chụp mới → kết quả kiểm |
| E2E (Playwright Test) | US trong 01-product.md. Project `chromium` chạy mọi spec (trừ `*webkit.spec.ts`); project `webkit` chạy US-14, US-15, US-20 đến US-22, US-30 đến US-33 (chọn theo mã US trong tên test, `grep` ở `playwright.config.ts`) cộng `e4-gesture-webkit.spec.ts`. Phần WebKit không làm được thì `test.skip` theo `browserName` kèm lý do: đọc clipboard, CDP pinch, vòng Tab (Safari mặc định bỏ nút khi Tab), ảnh chuẩn. Cử chỉ: Chromium dùng `page.mouse.wheel` + `Control` cho logic camera và CDP `Input.synthesizePinchGesture` (nguồn chuột) để kiểm trang không bị zoom (`visualViewport.scale` giữ 1); WebKit của Playwright chỉ có `GestureEvent` nên test bằng sự kiện `gesture*` tổng hợp, Safari thật kiểm bằng checklist tay. Cùng comment, prototype, review so sánh |
| Hiệu năng | `fixtures/perf-project` 60 frame, đo bằng delta giữa các `requestAnimationFrame` (hàm đo ở `e2e/support/frame-timing.ts`). Ba kịch bản 2,5 s (pan xem toàn bộ, zoom xem toàn bộ, pan ở 40% với iframe thật): p95 ≤ 1,5 lần chu kỳ rảnh và khung rớt (> 2 chu kỳ) ≤ 5%. **Trace 10 s liên tục** trộn pan và chụm, có đoạn đứng ở 40% với iframe thật: **khung lỡ** là khung có delta rAF > 1,5 lần chu kỳ rảnh (chu kỳ rảnh đo 1,5 s ngay trước trace; 60 Hz là 16,7 ms nên ngưỡng 25 ms), tỉ lệ khung lỡ phải < 5%, iframe sống luôn ≤ 8 (`missedRatio` trong `frame-timing.ts`). Chạy Chrome có giao diện (`PERF_CHROME=1`) cho số liệu thật, đối chứng CDP Tracing khi cần. **Mở project đã có cache** < 1,5 s: sau khi mọi ảnh của perf-project có đủ (cả hai theme), khởi động lại server với cùng `STUDIO_HOME` (`SIGUSR2` vào `e2e/support/serve.mjs`, không xoá `.studio`), đo từ `page.goto` tới lúc mọi `img` của frame trong vùng nhìn có `complete` và `naturalWidth > 0` trên Chromium headless; renderer không được gọi lại và không có `frame.snapshot` nào trong 2 s đầu |
| Hồi quy giao diện Studio | Ảnh chụp chuẩn của trang chủ, canvas, từng panel ở sáng/tối; so bằng pixelmatch, ngưỡng 0.1% |
