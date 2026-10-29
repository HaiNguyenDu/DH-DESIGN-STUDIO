# 02 · Giao diện và trải nghiệm của Studio

Studio là công cụ để xem thiết kế, nên **giao diện của nó phải lùi lại phía sau**: chrome trung tính, một màu nhấn cho chọn và focus, chữ nhỏ gọn, không trang trí. Thiết kế của người dùng là thứ duy nhất có màu trên màn hình. Tham chiếu cảm giác: Figma (canvas, phím tắt), Linear (độ gọn, tốc độ, bảng lệnh), Raycast (bàn phím trước).

Chính giao diện Studio cũng phải qua rubric và luật chống "nhìn như AI làm" ở [05-quality-gates.md](05-quality-gates.md) trước khi code (xem mốc M0 trong [06-delivery-plan.md](06-delivery-plan.md)).

## 1. Ngôn ngữ thị giác

### 1.1 Token màu (đã kiểm tương phản WCAG bằng phép tính, không ước lượng)

Light:

| Token | Giá trị | Dùng cho | Tương phản đã kiểm |
|---|---|---|---|
| `canvas.bg` | `#E9E9E6` | Nền canvas | |
| `panel.bg` | `#FFFFFF` | Thanh trên, panel trái/phải, popover | |
| `panel.subtle` | `#F5F5F3` | Ô nhập, hàng hover, nhóm trong panel | |
| `border.default` | `#E4E4E1` | Viền panel, đường chia | trang trí, không mang nghĩa |
| `border.strong` | `#8C8C86` | Viền ô nhập, control cần nhận biết | 3.38:1 trên panel |
| `text.primary` | `#1B1B19` | Chữ chính | 17.25:1 trên panel, 14.18:1 trên canvas |
| `text.secondary` | `#5C5C57` | Nhãn, meta, nhãn frame trên canvas | 6.72:1 trên panel, 5.53:1 trên canvas |
| `text.tertiary` | `#6E6E68` | Placeholder, gợi ý phím tắt (chỉ trên panel) | 5.13:1 trên panel. **Không dùng trên canvas** (4.22:1) |
| `accent` | `#2B57E0` | Viền chọn, focus ring, nút chính, link | 5.93:1 trên panel; chữ trắng trên accent 5.93:1 |
| `accent.soft` | `#E8EEFD` | Hàng đang chọn trong danh sách, tab đang bật | chữ accent 5.10:1, chữ chính 14.85:1 |
| `pin` | `#F5B83D` + viền 1.5px `text.primary` | Ghim comment | số trong ghim 9.70:1; viền tối 14.18:1 trên canvas (màu vàng một mình chỉ 1.46:1 nên **bắt buộc viền**) |
| `success` / `.soft` | `#1B7340` / `#E7F5EC` | Đạt, đã sửa | 5.88:1 trên panel, 5.23:1 trên soft |
| `warning` / `.soft` | `#9A5B00` / `#FDF3E1` | Nên sửa | 5.43:1 / 4.93:1 |
| `error` / `.soft` | `#C8312F` / `#FCEBEA` | Lỗi chặn | 5.34:1 / 4.63:1 |

Dark:

| Token | Giá trị | Tương phản đã kiểm |
|---|---|---|
| `canvas.bg` | `#141413` | |
| `panel.bg` | `#1F1F1D` | |
| `panel.subtle` | `#292927` | |
| `border.default` | `#33332F` | |
| `text.primary` | `#EDEDEA` | 14.07:1 trên panel |
| `text.secondary` | `#A9A9A3` | 6.99:1 trên panel, 7.80:1 trên canvas |
| `text.tertiary` | `#8E8E88` | 5.01:1 trên panel, 5.60:1 trên canvas |
| `accent` (chữ, viền) | `#7A9BFF` | 6.26:1 trên panel, 6.99:1 trên canvas |
| `accent.fill` (nền nút) | `#3D66F0` | chữ trắng 4.82:1 |
| `accent.soft` | `#1E2540` | chữ accent 5.71:1 |
| `pin` | `#F5B83D` + viền `#141413` | 10.36:1 trên canvas |
| `success` / `warning` / `error` | `#4CC27F` / `#E8A23A` / `#FF6B66` | 7.34 / 7.59 / 5.93 trên panel |

Quy tắc màu:
- Màu nhấn chỉ cho: phần tử đang chọn, focus, nút chính duy nhất của hộp thoại, link. Không tô màu nhấn cho icon trang trí.
- Đỏ, vàng, xanh chỉ cho trạng thái bộ kiểm và comment, luôn kèm icon và chữ.
- Theme theo hệ thống mặc định, đổi được trong menu; nhớ lựa chọn.

### 1.2 Chữ

- Font UI: **Inter** (đủ dấu tiếng Việt), đóng gói cục bộ, không tải từ CDN.
- Font số đo, mã màu, mã lỗi: **JetBrains Mono** 12, `font-variant-numeric: tabular-nums` cho mọi số thay đổi (zoom %, toạ độ) để không nhảy bề rộng.
- Thang: 12 (meta, nhãn panel), 13 (nội dung panel, mặc định), 14 (tiêu đề nhóm), 16 (tiêu đề hộp thoại), 20 (tiêu đề trang chủ). Độ đậm 400 và 600, thêm 500 cho nhãn tab.
- Sentence case cho mọi nhãn. Không viết hoa toàn bộ.

### 1.3 Khoảng cách, bo góc, bóng, icon

- Thang khoảng cách 4/8/12/16/24/32.
- Bo góc: 6 (ô nhập, nút nhỏ), 8 (nút, card nhỏ), 12 (card project, hộp thoại), full (chip, ghim).
- Bóng: chỉ cho popover, menu, hộp thoại, toast: `0 8px 24px rgba(20,20,19,0.12), 0 1px 2px rgba(20,20,19,0.08)`. Panel cố định dùng viền, không bóng. Frame trên canvas có bóng rất nhẹ `0 1px 3px rgba(20,20,19,0.10)` để tách khỏi nền.
- Icon chrome: **Lucide**, nét 1.5, cỡ 16 trong panel và 20 trên thanh trên. Một bộ duy nhất cho chrome. Không trộn với Material Symbols (bộ đó dành cho thiết kế của app).

### 1.4 Chuyển động

- Camera bay tới frame: 240 ms, `cubic-bezier(0.2, 0, 0, 1)`.
- Panel mở/đóng: 160 ms. Popover: 120 ms opacity + dịch 4 px.
- Hover và bấm chỉ đổi màu nền hoặc opacity. Không scale, không nảy.
- `prefers-reduced-motion`: camera nhảy thẳng, không bay.

## 2. Trang chủ

```
┌──────────────────────────────────────────────────────────────────────────┐
│ ▣ Design Studio                      [⌘K Tìm project, màn...]   ◐   ⚙    │ 48
├───────────────┬──────────────────────────────────────────────────────────┤
│ Workspace     │  StarNest                                 [+ Project mới]│
│ ● StarNest  6 │  Đang làm · Đã lưu trữ           Sắp xếp: Cập nhật ▾     │
│   Cá nhân   2 │  ┌────────────┐ ┌────────────┐ ┌────────────┐            │
│               │  │ [ảnh bìa]  │ │ [ảnh bìa]  │ │ [ảnh bìa]  │            │
│ + Workspace   │  │ Học lái ô tô│ │ AI Chat    │ │ Journal    │            │
│               │  │ Android · 24 màn          │ │            │            │
│               │  │ 3 góp ý mở · 1 lỗi chặn   │ │            │            │
│               │  │ 2 giờ trước               │ │            │            │
│               │  └────────────┘ └────────────┘ └────────────┘            │
└───────────────┴──────────────────────────────────────────────────────────┘
```

- Sidebar workspace 240 px. Mỗi workspace có số project. Kéo để đổi thứ tự.
- Card project 280 px rộng, ảnh bìa tỉ lệ 4:3 lấy từ frame bìa (chọn được trong cài đặt project), bo 12, viền `border.default`, hover nền `panel.subtle`.
- Dòng meta: số góp ý mở và số lỗi chặn chỉ hiện khi > 0, có icon và màu trạng thái.
- Menu chuột phải trên card: Mở, Đổi tên, Chọn ảnh bìa, Mở thư mục trong Finder, Xuất gói tĩnh, Lưu trữ.
- Hộp thoại "Project mới": Tên, Workspace, Nền tảng (Android / iOS / Cả hai), Thiết bị mặc định, Ngôn ngữ nội dung (vi, en…). Slug tự sinh từ tên (bỏ dấu), sửa được. Nút chính "Tạo project".

## 3. Màn project

```
┌──────────────────────────────────────────────────────────────────────────┐
│ ‹ StarNest / Học lái ô tô ▾   Màn hình ▾ │ Xem  Inspect  Comment │ ▶  37% ▾  ⇪ │ 48
├──────────────┬───────────────────────────────────────────┬───────────────┤
│ Page         │                                           │ Inspect       │
│  Màn hình    │   Onboarding                              │ Comment  (3)  │
│  Design sys. │   S01 · Chào mừng  Đã duyệt               │ Kiểm     (1)  │
│  Review v1   │   ┌──────┐   ┌──────┐ ┌──────┐            │ Thông tin     │
│  Review v2   │   │      │   │      │ │      │            │───────────────│
│──────────────│   │      │   │      │ │      │            │ (nội dung tab)│
│ Layer        │   └──────┘   └──────┘ └──────┘            │               │
│ ▾ Onboarding │                                           │               │
│    S01 Chào  │   Lý thuyết                               │               │
│    S02 Chọn  │   S07 · Làm bài thi ● 1                   │               │
│ ▾ Lý thuyết  │   ┌──────┐ ┌──────┐                       │               │
│    S07 Làm.. │   │      │ │      │                 ┌───┐ │               │
│      Hết giờ │   └──────┘ └──────┘                 │map│ │               │
└──────────────┴───────────────────────────────────────────┴───────────────┘
```

- Thanh trên 48 px: breadcrumb (bấm workspace về trang chủ), chọn page, nhóm chế độ (Xem `V`, Inspect `I`, Comment `C`), nút Chạy thử `P`, ô zoom (bấm mở menu: Phóng to, Thu nhỏ, Vừa tất cả, Vừa vùng chọn, 50%, 100%, 200%), nút Chia sẻ.
- Panel trái 256 px, đổi được 200 đến 400. Hai vùng: Page và Layer. Layer là cây Section → Frame → Trạng thái. Hàng có mã màn, tên, chấm lỗi. Ô lọc ở đầu (`⌘F`).
- Panel phải 304 px, tab: Inspect, Comment, Kiểm, Thông tin (meta của frame, file nguồn, lần sửa cuối, agent sửa).
- `⌘\` ẩn/hiện toàn bộ panel như Figma.
- Minimap 200 × 140 góc dưới phải, ẩn/hiện bằng `M`, kéo khung để di chuyển.

## 4. Canvas

### 4.1 Bố cục frame trên canvas

- Mỗi section là một hàng ngang theo thứ tự luồng trong `project.json`. Nhãn section 14/600 ở trên, cách hàng frame 40.
- Frame gốc theo thứ tự mã màn. Frame trạng thái của nó xếp ngay bên phải, cách 40; giữa các nhóm màn gốc cách 120.
- Giữa các section cách 240.
- Vị trí tính tự động từ hợp đồng. Bản 1 không kéo frame; bản 1.1 cho kéo và lưu `canvas.json`.

### 4.2 Nhãn frame

- Dòng nhãn nằm trên frame 8 px (theo toạ độ màn hình): `S07 · Làm bài thi`, chip trạng thái màn, chấm lỗi kiểm (đỏ có số nếu có lỗi chặn, vàng nếu chỉ có nên sửa), số comment mở.
- Nhãn **giữ cỡ chữ cố định 12 px trên màn hình** bất kể zoom. Khi zoom < 15% chỉ còn mã màn. Khi zoom < 6% ẩn nhãn, giữ nhãn section.
- Bấm nhãn để chọn frame. Bấm đúp nhãn để zoom vừa frame.

### 4.3 Chọn và hover

- Hover frame: viền 1 px `accent` (độ dày theo màn hình, không theo zoom).
- Chọn: viền 2 px `accent`, nhãn chuyển màu `accent`.
- `Esc` bỏ chọn. Bấm vùng trống bỏ chọn.

### 4.4 Điều khiển camera

| Thao tác | Hành vi |
|---|---|
| Hai ngón trên trackpad | Pan |
| Chụm ngón (Chrome: wheel có `ctrlKey`; Safari: `gesturechange`) | Zoom quanh con trỏ |
| `⌘` + cuộn chuột | Zoom quanh con trỏ |
| Cuộn chuột thường | Pan dọc; `⇧` + cuộn pan ngang |
| `Space` + kéo, nút giữa + kéo, công cụ `H` | Pan |
| `⌘=` / `⌘−` | Zoom theo bậc quanh tâm màn hình |
| `⇧0` / `⇧1` / `⇧2` | 100% / vừa tất cả / vừa vùng chọn |
| Bấm đúp frame | Zoom vừa frame |
| `N` / `⇧N` | Frame kế / trước, camera bay tới |

- Khoảng zoom 2% đến 800%. Bậc zoom: 2, 5, 10, 15, 25, 33, 50, 75, 100, 150, 200, 300, 400, 800.
- Pan có quán tính nhẹ khi thả trackpad (theo hệ thống, không tự thêm).
- Chặn zoom trang của trình duyệt khi con trỏ trên canvas, kể cả khi con trỏ nằm trên iframe (iframe nhận sự kiện thì chuyển tiếp về canvas, xem 04-architecture.md mục 3).

### 4.5 Mức chi tiết

- Zoom xa hoặc frame ngoài vùng nhìn: frame hiện ảnh chụp.
- Zoom ≥ 35% và frame trong vùng nhìn: frame chuyển sang iframe thật để inspect, comment, cuộn nội dung.
- Việc đổi giữa ảnh và iframe **không được làm frame nhấp nháy hay lệch 1 px**: ảnh chụp ở cùng kích thước, iframe chỉ thay khi đã render xong.
- Trong lúc đang pan/zoom, mọi frame giữ nguyên cách hiển thị; đổi chỉ diễn ra khi camera đứng yên 150 ms.

## 5. Inspect

- Bật bằng `I`. Hover phần tử trong frame: viền xanh 1 px, nhãn nhỏ góc trên trái `data-node` và kích thước (`S07.optionA · 364 × 56`).
- Bấm để chọn. Panel Inspect:
  - **Bố cục:** W, H, X, Y trong frame; padding (sơ đồ hộp 4 cạnh); gap; hướng flex; căn.
  - **Kiểu:** fill (ô màu, hex, tên token, hoặc cảnh báo vàng "không phải token"); viền; bo góc; bóng (tên effect token nếu khớp).
  - **Chữ:** font, cỡ, độ đậm, line height, letter spacing, tên text style nếu khớp; tương phản với nền thực tế (tính trên ảnh chụp tại vị trí chữ) kèm mức đạt AA/AAA.
  - **Hợp đồng:** `data-node`, `data-role`, `data-nav` nếu có.
  - Mỗi giá trị bấm để chép.
- Giữ `⌥`: đo khoảng cách từ phần tử đang chọn tới phần tử dưới con trỏ, vẽ đường đỏ và số, như Figma.
- Phím mũi tên lên/xuống: chọn phần tử cha/con đầu.

## 6. Comment

- Chế độ Comment (`C`): con trỏ thành ghim. Bấm vào frame mở ô soạn ngay tại chỗ; `Enter` gửi, `⇧Enter` xuống dòng, `Esc` huỷ.
- Ghim: tròn 24 px, nền `pin`, viền 1.5 px tối, số thứ tự thread trong frame. Ghim giữ cỡ 24 px trên màn hình khi zoom. Thread đã đóng ẩn mặc định.
- Bấm ghim mở popover thread: người viết, thời gian, nội dung, trả lời, nút trạng thái.
- Trạng thái và ý nghĩa:
  - **Mở**: chưa ai xử lý.
  - **Đã sửa**: agent báo đã sửa, kèm phiên bản. Hiện nút "Xác nhận đóng" và "Mở lại" cho người.
  - **Đã đóng**: người xác nhận.
  - **Không sửa**: có lý do bắt buộc.
- Agent trả lời hiển thị huy hiệu chữ "Agent" bên cạnh tên, không dùng màu riêng.
- Tab Comment trong panel phải: lọc Mở / Đã sửa / Tất cả, theo frame, theo người viết; sắp theo mới nhất. Bấm thread → camera bay tới ghim.
- Nút "Chép cho agent": chép toàn bộ comment mở của project dạng Markdown có mã màn, phần tử, nội dung (dự phòng khi agent không dùng CLI).

## 7. Kiểm

- Tab Kiểm hiện lỗi của frame đang chọn, hoặc của cả project khi không chọn gì.
- Nhóm theo mức: Chặn, Nên sửa, Gợi ý. Mỗi dòng: mã luật, mô tả ngắn, phần tử, giá trị đo, giá trị mong đợi.
- Bấm dòng: frame chuyển iframe, phần tử vi phạm được tô viền đỏ đứt nét.
- Miễn trừ: nút "Miễn trừ" yêu cầu lý do, ghi vào file của frame (xem 03-design-contract.md).
- Khi bộ kiểm đang chạy: vòng nhỏ trên nhãn frame, không chặn thao tác.

## 8. Prototype

- `P` hoặc nút ▶: lớp phủ toàn cửa sổ, nền `canvas.bg` tối 85%, khung thiết bị ở giữa theo tỉ lệ 1:1 nếu vừa, nhỏ hơn thì thu theo tỉ lệ nguyên.
- Thanh trên lớp phủ: tên màn hiện tại, nút về màn đầu, chọn thiết bị (nếu project có nhiều), nút "Mở trên canvas", `Esc` thoát.
- Bấm vùng có `data-nav` để chuyển màn, chuyển cảnh mặc định: trượt ngang 240 ms khi đi tới, ngược lại khi lùi; `data-nav-transition="none|fade|slide-up"` cho sheet.
- Bấm vùng chết: các vùng bấm được loé viền xanh 400 ms.
- Phím `←` lùi lịch sử, `R` về màn đầu.

## 9. Review

- Page "Review vN" bày các màn trong vòng thành lưới, mỗi frame có thẻ điểm bên dưới: 8 ô điểm 1 đến 5, verdict PASS/REVISE (chữ và icon), số mục sửa theo mức.
- Bấm một frame: panel phải tab Review hiện bảng điểm chi tiết và danh sách sửa; từng mục sửa có trạng thái (chưa sửa, đã sửa, reviewer xác nhận).
- So sánh: chọn hai phiên bản của cùng màn, ba kiểu: **Cạnh nhau**, **Thanh trượt** (kéo vạch dọc), **Khác biệt** (tô hồng vùng điểm ảnh khác, có tỉ lệ % thay đổi).
- Trang tổng quan vòng: số PASS/REVISE, điểm trung bình từng tiêu chí, quy tắc chung mới chốt trong vòng.

## 10. Bảng lệnh `⌘K`

- Tìm theo: mã màn ("S07"), tên màn, tên project, tên lệnh ("Vừa tất cả", "Chạy thử", "Xuất gói tĩnh", "Đổi theme").
- Kết quả nhóm theo loại, `↑↓` chọn, `Enter` chạy, gợi ý phím tắt bên phải mỗi lệnh.

## 11. Bảng phím tắt đầy đủ

| Phím | Việc |
|---|---|
| `⌘K` | Bảng lệnh |
| `V` / `I` / `C` / `H` | Xem / Inspect / Comment / Bàn tay |
| `P` | Chạy thử từ frame đang chọn |
| `⇧0` `⇧1` `⇧2` | 100% / vừa tất cả / vừa vùng chọn |
| `⌘=` `⌘−` | Phóng to / thu nhỏ |
| `N` `⇧N` | Frame kế / trước |
| `M` | Minimap |
| `⌘\` | Ẩn/hiện panel |
| `⌘F` | Lọc layer |
| `⌥` (giữ) | Đo khoảng cách |
| `Esc` | Thoát chế độ hoặc bỏ chọn |
| `?` | Bảng phím tắt |

`?` mở hộp thoại liệt kê phím tắt theo nhóm.

## 12. Trạng thái phải thiết kế

| Nơi | Trạng thái |
|---|---|
| Trang chủ | Chưa có workspace (lần đầu mở: một bước tạo workspace); workspace rỗng; đang tải (khung card xám nhạt, không spinner); project lỗi đọc (card có viền lỗi, đường dẫn và lỗi) |
| Canvas | Project rỗng (hướng dẫn và câu lệnh giao agent, nút chép); frame lỗi render (frame xám có mã lỗi và đường dẫn file, không vỡ canvas); file đang được ghi dở (giữ bản cũ tới khi hợp lệ) |
| Kết nối | Mất server: thanh mảnh trên đỉnh "Mất kết nối với server, đang thử lại" và tự kết nối lại; dữ liệu cũ vẫn xem được |
| Comment | Gửi lỗi (giữ nội dung, nút thử lại); phần tử neo đã đổi |
| Kiểm | Đang chạy; không có lỗi ("Không có lỗi" một dòng, không minh hoạ) ; bộ kiểm lỗi (hiện lý do) |
| Prototype | Màn đích không tồn tại (toast "S12 chưa có" và ở lại màn hiện tại) |
| Review | Chưa có vòng review (nút "Bắt đầu vòng 1" và câu lệnh agent) |

## 13. Copy

- Tiếng Việt, ngắn, giọng điềm đạm. Một khái niệm một từ: "màn" (không lẫn "screen", "trang"), "góp ý" cho comment trên UI, "kiểm" cho checks, "vòng review".
- Không gạch dài "—", không emoji, không dấu "!" trên UI.
- Số liệu dạng "3 góp ý mở", thời gian tương đối "2 giờ trước", tooltip hiện thời gian đầy đủ.
- Chuỗi UI tập trung trong `apps/web/src/i18n/vi.ts`.

## 14. Tiếp cận

- Mọi control dùng được bằng bàn phím, focus ring 2 px `accent` cách 2 px.
- Cây Layer là bản thay thế có thể đọc bằng trình đọc màn hình cho canvas: chọn hàng Layer = chọn frame.
- Ô bấm của chrome ≥ 28 × 28 trên desktop, nút chính ≥ 32 cao.
- Popover và hộp thoại bẫy focus, `Esc` đóng, trả focus về chỗ cũ.
