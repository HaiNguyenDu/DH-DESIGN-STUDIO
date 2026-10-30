# Design Studio · Bộ yêu cầu cho đội agent triển khai

Design Studio là công cụ chạy trên máy (macOS) để **xem, review và góp ý thiết kế app mobile** trên một canvas vô hạn kiểu Figma. Thiết kế do agent thiết kế viết bằng HTML/CSS theo một hợp đồng chung. Studio hiển thị, chấm lỗi tự động, nhận góp ý của người, quản lý vòng review, rồi xuất bản kế hoạch dựng lại trong Figma.

Mục tiêu cao nhất: **giúp agent thiết kế ra UI đẹp nhất và giúp người review nhanh nhất.** Mọi quyết định trong bộ tài liệu này phục vụ hai việc đó.

## Đọc theo thứ tự

| File | Nội dung | Ai bắt buộc đọc |
|---|---|---|
| [01-product.md](01-product.md) | Mục tiêu, người dùng, phạm vi, ngoài phạm vi, user story, tiêu chí nghiệm thu | Tất cả |
| [02-studio-ux-ui.md](02-studio-ux-ui.md) | Giao diện và trải nghiệm của chính Studio: bố cục, canvas, phím tắt, trạng thái, token thị giác | Frontend, QA, reviewer UI |
| [03-design-contract.md](03-design-contract.md) | Hợp đồng dữ liệu: cấu trúc thư mục, định dạng màn, token, comment, review. Đây là "API" giữa agent thiết kế và Studio | Tất cả, đặc biệt agent thiết kế |
| [04-architecture.md](04-architecture.md) | Stack, module, render canvas, live reload, API, CLI, MCP, hiệu năng | Backend, frontend, CLI/MCP |
| [05-quality-gates.md](05-quality-gates.md) | Bộ kiểm tự động, rubric review, luồng duyệt | Checks engine, agent thiết kế, reviewer |
| [06-delivery-plan.md](06-delivery-plan.md) | Mốc, chia việc cho đội agent, Definition of Done, test nghiệm thu | Lead, tất cả |

## Quyết định đã chốt

| # | Quyết định | Lý do |
|---|---|---|
| D1 | Bản 1 **chỉ xem, góp ý, inspect, prototype, review**. Không kéo thả hay chỉnh sửa thiết kế trên canvas | Sửa là việc của agent thiết kế. Editor kiểu Figma là một phần mềm khác, gấp nhiều lần khối lượng |
| D2 | **File thường là nguồn sự thật**, không dùng database. Mỗi project là một thư mục, đưa lên git được | Agent đọc, ghi trực tiếp; nhiều agent làm song song không cần dịch vụ trung gian |
| D3 | **Node 24 + TypeScript, ESM toàn repo**. Frontend React + Vite. Server **NestJS 12 trên `platform-fastify`**, hai app 4317 và 4318 trong một tiến trình, dùng chung lõi thuần TS `packages/core` (index, watcher, renderer pool). WebSocket bằng `WsAdapter` mặc định, tin nhắn `{event,data}`. Validation bằng zod qua `StandardSchemaValidationPipe`. Playwright cho ảnh chụp và bộ kiểm | Máy đã có Node 24. Bộ kiểm và ảnh chụp cần trình duyệt headless, Python thuần không làm được. Nest 12 phát hành dạng ESM; lõi tách khỏi Nest để CLI dùng được khi server tắt |
| D4 | Canvas render bằng **DOM + CSS transform**, mỗi frame là iframe chứa HTML thật; zoom xa thì thay bằng ảnh chụp | Màn là HTML thật nên inspect, bấm thử được; ảnh chụp giữ canvas mượt khi có hàng chục màn |
| D5 | Token theo chuẩn **DTCG 2025.10** (W3C Community Group), sinh ra CSS variables, tên trùng với biến Figma | Chuẩn ổn định đầu tiên, có theming; chuyển sang Figma là ánh xạ một-một |
| D6 | Dữ liệu tách khỏi mã nguồn: mã ở repo `DH-Design-Studio`, dữ liệu ở `STUDIO_HOME` (mặc định `~/DesignStudio`) | Cập nhật Studio không đụng vào thiết kế; git của từng project độc lập |
| D7 | Mỗi comment thread là **một file riêng** | Người và nhiều agent ghi cùng lúc không đè nhau |
| D8 | App trên Dock: **bản 1 cài dạng web app (PWA)** từ Chrome hoặc Safari, server tự chạy khi đăng nhập (launchd). Bọc Electron là tuỳ chọn ở mốc cuối | PWA có icon Dock và cửa sổ riêng mà không tốn công. Electron dùng cùng nhân Chromium với Playwright nên ảnh chụp và hiển thị khớp nhau; Tauri cần Rust (máy chưa có) và dùng WebKit, lệch với ảnh chụp |
| D9 | Agent dùng Studio qua **CLI `studio` và MCP server**, mọi lệnh có đầu ra JSON | Agent tự kiểm, tự chụp, đọc và trả lời comment mà không cần người chép qua lại |

## Quyết định thay đổi so với trao đổi trước

Theo nguyên tắc rà lại tiền đề, các ý đã nói trong chat trước đây được đổi như sau:

| Ý cũ | Ý mới | Vì sao lý do cũ không còn đúng |
|---|---|---|
| Server Python có sẵn, không cài gì | Node 24 + Playwright | Cần trình duyệt headless cho ảnh chụp và bộ kiểm; Node đã có trên máy |
| Một file `feedback.json` cho góp ý | Mỗi thread một file trong `comments/` | Nhiều người viết cùng lúc sẽ đè nhau |
| Dữ liệu nằm trong `design-studio/workspaces/` | Dữ liệu ở `STUDIO_HOME`, tách khỏi mã | Mã và dữ liệu có vòng đời và git khác nhau |
| Chia sẻ bằng Artifact riêng từng lần | Lệnh `studio export static` ra gói tĩnh, rồi đăng ở đâu cũng được | Dùng cho mọi project, không phụ thuộc một kênh |
| Bọc app Mac sau | PWA trước, Electron tuỳ chọn | PWA cho icon Dock ngay mà không tốn công |

## Câu hỏi đã chốt (trước đây là câu hỏi mở, chủ sản phẩm đã trả lời)

1. ~~Workspace đầu tiên tên gì, chia theo công ty hay theo nhóm sản phẩm?~~ **Đã chốt:** chủ sản phẩm tự tạo workspace (bằng `studio workspace create` hoặc trang tạo workspace), repo không dựng sẵn workspace nào.
2. ~~Có cần xem trên điện thoại thật qua mạng LAN (quét QR) ngay bản 1 không?~~ **Đã chốt:** có. Chế độ LAN đã làm ở mốc M4 (docs/04 mục 9); chưa thử trên điện thoại thật.
3. ~~Có cần dark mode cho chính các app được thiết kế không?~~ **Đã chốt:** có. `project.themes` nhận `["light"]`, `["dark"]` hoặc `["light","dark"]`; token chia theo resolver nhiều file (docs/03 mục 7). Figma free chỉ có 1 mode biến, nên light/dark thành 2 mode khi dùng gói Professional trở lên.
4. ~~Project đầu tiên chạy thử (pilot) có phải là app học lái ô tô không?~~ **Đã chốt:** có, chạy pilot luôn với project "Học lái ô tô".

## Nguồn tham khảo đã dùng

- Design Tokens Format Module 2025.10: https://www.w3.org/community/reports/design-tokens/CG-FINAL-format-20251028/
- Thông báo bản ổn định DTCG: https://www.w3.org/community/design-tokens/2025/10/28/design-tokens-specification-reaches-first-stable-version/
- Xử lý pinch trên Safari (GestureEvent) và Chromium (wheel + ctrlKey): https://dev.to/danburzo/pinch-me-i-m-zooming-gestures-in-the-dom-a0e
- Cách tldraw xử lý gesture: https://unpkg.com/@tldraw/editor@5.0.1/src/lib/hooks/useGestureEvents.ts
- Giới hạn pan/zoom trên web: https://www.mappedin.com/resources/blog/why-panning-and-zooming-in-a-web-app-cant-be-perfect/
- Kiến trúc render canvas (Figma WebGL, tldraw/Excalidraw Canvas2D/SVG): https://github.com/xiaoiver/infinite-canvas-tutorial
- So sánh Tauri 2 và Electron 2026: https://tech-insider.org/tauri-vs-electron-2026/
