# 06 · Kế hoạch triển khai

## 1. Đội agent

| Vai | Phụ trách | Không làm |
|---|---|---|
| **Lead** | Giữ hợp đồng (`packages/contract`), chia việc, review PR, chốt quyết định, cập nhật `docs/` | Không tự viết hết; không đổi hợp đồng mà không tăng `schemaVersion` |
| **Studio designer** | Mockup HTML cho giao diện Studio (M0), sau đó review giao diện mỗi mốc | Không code tính năng |
| **Canvas engineer** | `apps/web` phần canvas: camera, gesture, LOD, overlay, minimap, prototype | Không làm panel |
| **UI engineer** | `apps/web` phần chrome: trang chủ, panel, bảng lệnh, hộp thoại, `packages/ui` | Không làm canvas |
| **Platform engineer** | `apps/server`, watcher, renderer pool, `frame-runtime`, gói tĩnh, PWA, launchd | |
| **Quality engineer** | `packages/checks`, `packages/tokens`, xuất figma-plan | |
| **Tooling engineer** | `packages/cli`, `packages/mcp`, cập nhật skill `mobile-app-design` | |
| **QA** | Test E2E theo US, test hiệu năng, hồi quy giao diện; được quyền chặn merge | Không sửa code tính năng |

Mỗi agent làm trên branch riêng hoặc worktree riêng; merge qua lead. Commit một dòng ngắn, không nhắc AI (theo quy ước của chủ repo).

## 2. Mốc

### M0 · Nền móng và giao diện được duyệt

- Lead: dựng monorepo, lint, format, Vitest, Playwright Test; viết `packages/contract` đủ mọi schema ở 03-design-contract.md, xuất JSON Schema.
- Lead + Quality: `fixtures/sample-project` (12 frame, có trạng thái, comment, một vòng review) và bộ sinh `fixtures/perf-project` (60 frame).
- Studio designer: mockup HTML tĩnh của Studio theo 02-studio-ux-ui.md: trang chủ, canvas có hai panel, Inspect, Comment, Kiểm, Prototype, Review, hộp thoại Project mới, bảng lệnh, các trạng thái mục 12; sáng và tối.
- Một reviewer độc lập chấm mockup theo 05-quality-gates.md mục 3 và mục 5 tới khi PASS. **Chủ sản phẩm duyệt mockup** trước khi sang M1.

Nghiệm thu: schema có test; mockup PASS và được duyệt.

### M1 · Xem được (canvas cơ bản)

- Platform: server, index, watcher, phục vụ frame ở 4318 kèm runtime, renderer pool sinh ảnh chụp, REST + WS.
- UI: trang chủ, workspace, project, hộp thoại tạo project, breadcrumb, panel Page và Layer, theme.
- Canvas: camera, mọi gesture ở 02-studio-ux-ui.md mục 4.4, bố cục section/frame, nhãn frame, chọn, LOD ảnh/iframe, minimap, deep link URL.
- Live reload từng frame.

Nghiệm thu: US-01, US-02, US-03, US-10 đến US-16; mục tiêu hiệu năng ở 04-architecture.md mục 3.3 và 5.2.

### M2 · Inspect và Comment

- Runtime: hit-test, rect, style, tra token ngược, neo comment.
- Canvas + UI: chế độ Inspect, đo khoảng cách `⌥`, panel Inspect; chế độ Comment, ghim, thread, panel Comment, "Chép cho agent".
- Server: API comment, ghi file nguyên tử.

Nghiệm thu: US-20 đến US-22, US-30 đến US-33. Test neo: đổi layout frame mẫu, ghim vẫn đúng phần tử.

### M3 · Bộ kiểm, token, CLI

- Quality: `packages/tokens` (DTCG 2025.10 → CSS, contrast), `packages/checks` đủ luật mục 1.1 đến 1.7; mỗi luật có HTML mẫu đạt và không đạt.
- UI: panel Kiểm, chấm lỗi trên nhãn frame, tô phần tử vi phạm, miễn trừ.
- Tooling: CLI đủ lệnh ở 04-architecture.md mục 6 (trừ review và export), `studio doctor`.

Nghiệm thu: US-40, US-41, US-70, US-71, US-72.

**Pilot:** sau M3, chạy thật project "Học lái ô tô" (Android) với skill `mobile-app-design`: design system và 2 màn chuẩn (Trang chủ, Làm bài thi). Lead ghi mọi chỗ hợp đồng gây vướng, sửa trước M4.

### M4 · Prototype, review, xem trên điện thoại

- Canvas: chế độ Prototype, chuyển cảnh, loé vùng bấm.
- UI + Platform: page Review, thẻ điểm, panel Review, so sánh ba kiểu, trang tổng quan vòng.
- Quality: luật xuyên màn mục 1.8.
- Tooling: lệnh `review`.
- Platform: chế độ LAN có token và QR (nếu chủ sản phẩm cần, xem câu hỏi mở trong README).

Nghiệm thu: US-50, US-51, US-60 đến US-62.

### M5 · Agent và Figma

- Tooling: MCP server đủ công cụ; hướng dẫn đăng ký trong `docs/agent-setup.md`.
- Quality: `studio export figma-plan`; thử dựng lại 2 màn chuẩn của pilot trong Figma qua MCP chỉ từ figma-plan, so ảnh Figma với ảnh Studio (lệch ≤ 2 px ở mọi `data-node`).
- Tooling: cập nhật skill `mobile-app-design`: bước 3 dựng trong Studio theo hợp đồng, vòng tự soi bằng CLI, review qua `studio review`, bước chuyển Figma từ figma-plan; cập nhật `assets/brief-template.md` với đường dẫn project và lệnh CLI.

Nghiệm thu: US-73, US-81; một agent thiết kế mới, chỉ đọc skill đã sửa, dựng được 1 màn đạt bộ kiểm mà không cần hỏi lại.

### M6 · Đóng gói

- Platform: PWA (manifest, icon, service worker), `studio service install`, gói tĩnh (US-80).
- Tuỳ chọn: Electron.
- QA: chạy toàn bộ E2E, hiệu năng, hồi quy giao diện ở sáng/tối.

Nghiệm thu: cài lên Dock, khởi động lại máy server tự chạy, gói tĩnh mở được bằng `file://`.

## 3. Definition of Done cho mọi việc

- Đúng US và tiêu chí nghiệm thu liên quan; có test (unit hoặc E2E) cho hành vi mới.
- Không lỗi TypeScript, lint sạch.
- Giao diện mới có ảnh chụp sáng/tối trong PR và đã được Studio designer xem.
- Chuỗi UI nằm trong file i18n, đúng quy tắc copy ở 02-studio-ux-ui.md mục 13.
- Đổi hợp đồng thì có migration và cập nhật 03-design-contract.md trong cùng PR.
- Đổi một tiền đề (tên, cấu trúc, quy tắc chung) thì PR liệt kê mọi chỗ dựa trên tiền đề cũ và đã rà lại.

## 4. Rủi ro và cách giảm

| Rủi ro | Giảm |
|---|---|
| Gesture Safari khác Chrome, zoom trang chen vào | Test riêng project WebKit trong Playwright; lớp chắn khi đang chụm (04-architecture.md mục 3.4) |
| Nhiều iframe làm canvas giật | Giới hạn 8 iframe, LOD ảnh, đo hiệu năng mỗi mốc |
| Chữ mờ sau khi zoom | Bỏ `will-change` khi đứng yên |
| Agent viết CSS không xuất Figma được | Luật C-CONTRACT-05 và danh sách CSS được phép; thử xuất figma-plan ngay từ pilot |
| Hợp đồng đổi giữa chừng làm vỡ project cũ | `schemaVersion` + migration + test trên fixtures |
| Đếm điểm ảnh tương phản sai khi nền là ảnh | Lấy mẫu nhiều điểm trong hộp chữ, dùng giá trị xấu nhất; báo "Nên sửa" kèm ảnh vùng đo khi nền không đồng nhất |
| Quy định nghiệp vụ trong copy lỗi thời (như bài thi mô phỏng đã bỏ từ 01/07/2026) | Số liệu nghiệp vụ đi qua `fixtures.json`, nguồn ghi ở `decisions.md` |

## 5. Lời giao việc mẫu cho lead

```
Bạn là lead của dự án Design Studio. Đọc toàn bộ docs/ của repo DH-Design-Studio theo thứ tự trong README.md.
Bắt đầu mốc M0 theo 06-delivery-plan.md. Chia việc cho đội theo bảng vai ở mục 1, mỗi agent một
branch hoặc worktree. Không sang M1 khi mockup giao diện Studio chưa PASS reviewer và chưa được
chủ sản phẩm duyệt. Mỗi cuối mốc, báo: việc đã xong theo US, kết quả test, ảnh chụp, rủi ro mới,
quyết định đã đổi so với docs (và đã cập nhật docs chưa).
Hỏi chủ sản phẩm 4 câu hỏi mở trong README.md trước khi bắt đầu M1.
```
