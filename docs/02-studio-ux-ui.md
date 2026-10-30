# 02 · Giao diện và trải nghiệm của Studio

Studio là công cụ để xem thiết kế, nên **giao diện của nó phải lùi lại phía sau**: chrome nhiều lớp nhưng trung tính, một màu nhấn (tím iris) cho chọn và focus, chữ nhỏ gọn. Thiết kế của người dùng là thứ nổi rõ nhất trên màn hình. Tham chiếu cảm giác: Figma (canvas, phím tắt), Linear (độ gọn, tốc độ, bảng lệnh), Raycast (bàn phím trước).

Chính giao diện Studio cũng phải qua rubric và luật chống "nhìn như AI làm" ở [05-quality-gates.md](05-quality-gates.md) trước khi code (xem mốc M0 trong [06-delivery-plan.md](06-delivery-plan.md)).

## 1. Ngôn ngữ thị giác

Nguồn sự thật của token là `apps/web/src/styles/studio-tokens.json` (DTCG), từ bản làm lại visual đã duyệt (mockup Studio, kiểu Linear/Figma). `tokens.css` được sinh từ file này, không sửa tay. Mục này thay cho bản token cũ (accent xanh `#2B57E0`, chrome phẳng).

Vật liệu của chrome: nền than hoặc xám ngà có lưới chấm, panel cố định có viền và bóng nhẹ, lớp nổi (popover, menu, bảng lệnh, hộp thoại, minimap) là kính mờ có viền sáng mép trên. Accent tím iris dùng tiết chế: chọn, focus, nút chính. Frame mobile là thứ nổi rõ nhất trên màn hình.

### 1.1 Token màu (đã kiểm tương phản WCAG bằng phép tính, không ước lượng)

Light:

| Token | Giá trị | Dùng cho | Tương phản đã kiểm |
|---|---|---|---|
| `canvas` | `#E8E8EB` (chấm lưới `#D2D2D9`) | Nền canvas | |
| `panel` | `#FAFAFB` (`panel-top` `#FFFFFF`) | Thanh trên, panel trái/phải | |
| `surface` / `elevated` | `#FFFFFF` | Card, ô nhập, lớp nổi | |
| `subtle` | `#F0F0F3` | Hàng hover, nhóm trong panel; `pressed` `#E7E7EC` | |
| `border` | `#E2E2E7` | Viền panel, đường chia | trang trí, không mang nghĩa |
| `border-strong` | `#8A8A96` | Viền ô nhập, control cần nhận biết | 3.27:1 trên panel |
| `text` | `#17171C` | Chữ chính | 17.12:1 trên panel, 14.61:1 trên canvas |
| `text-secondary` | `#52525C` | Nhãn, meta, nhãn frame trên canvas | 7.40:1 trên panel, 6.31:1 trên canvas |
| `text-tertiary` | `#64646F` | Placeholder, gợi ý phím tắt | 5.60:1 trên panel, 4.78:1 trên canvas |
| `accent` / `primary` | `#5B45E8` (hover `#4E38DB`, pressed `#4430C4`) | Viền chọn, focus ring, nút chính, link | 5.82:1 trên panel; chữ trắng trên primary 6.07:1 |
| `accent-soft` | `#EEEBFD` | Hàng đang chọn, tab đang bật | chữ accent 5.18:1, chữ chính 15.26:1 |
| `pin` | `#F5B83D` + viền 1.5px `pin-border` `#17171C` | Ghim góp ý | số trong ghim (`on-pin` `#17171C`) 10.04:1; viền tối 14.61:1 trên canvas |
| `success` / `.soft` | `#1B7340` / `#E7F5EC` | Đạt, đã sửa | 5.63:1 trên panel, 5.23:1 trên soft |
| `warning` / `.soft` | `#8F5400` / `#FDF3E1` | Nên sửa | 5.86:1 / 5.55:1 |
| `error` / `.soft` | `#B92B29` / `#FCEBEA` | Lỗi chặn | 5.85:1 / 5.29:1 |

Dark:

| Token | Giá trị | Tương phản đã kiểm |
|---|---|---|
| `canvas` | `#0C0C0F` (chấm lưới `#1E1E25`) | |
| `panel` | `#141418` (`panel-top` `#18181D`) | |
| `surface` / `elevated` / `subtle` / `pressed` | `#1A1A1F` / `#1E1E24` / `#212127` / `#2A2A31` | |
| `border` / `border-strong` | `#24242B` / `#74747F` | border-strong 3.98:1 trên panel |
| `text` | `#EDEDF0` | 15.72:1 trên panel, 16.72:1 trên canvas |
| `text-secondary` | `#A6A6B0` | 7.61:1 trên panel, 8.09:1 trên canvas |
| `text-tertiary` | `#8E8E99` | 5.67:1 trên panel, 6.03:1 trên canvas |
| `accent` (chữ, viền) | `#9D8CFF` | 6.67:1 trên panel, 7.10:1 trên canvas |
| `primary` (nền nút) | `#6B55F5` (hover `#5F48EC`, pressed `#5540DA`) | chữ trắng 4.95:1 |
| `accent-soft` | `#231E3D` | chữ accent 5.76:1 |
| `pin` | `#F5B83D` + viền `#0C0C0F` | số trong ghim 10.04:1 |
| `success` / `warning` / `error` | `#4CC27F` / `#E8A23A` / `#FF6B66` | 8.16 / 8.45 / 6.60 trên panel |

Quy tắc màu:
- Màu nhấn (tím iris) chỉ cho: phần tử đang chọn, focus, nút chính duy nhất của hộp thoại, link. Không tô màu nhấn cho icon trang trí.
- Đỏ, vàng, xanh chỉ cho trạng thái bộ kiểm và góp ý, luôn kèm icon và chữ.
- Overlay Inspect (`--ov-*`) lấy từ chính các token trên theo theme của app đang xem, không theo theme Studio.
- Theme theo hệ thống mặc định, đổi được trong menu; nhớ lựa chọn.

### 1.2 Chữ

- Font UI: **Inter** (đủ dấu tiếng Việt), đóng gói cục bộ, không tải từ CDN.
- Font số đo, mã màu, mã lỗi: **JetBrains Mono** 12, `font-variant-numeric: tabular-nums` cho mọi số thay đổi (zoom %, toạ độ) để không nhảy bề rộng.
- Thang: 12 (meta, nhãn panel), 13 (nội dung panel, mặc định), 14 (tiêu đề nhóm), 16 (tiêu đề hộp thoại), 20 (tiêu đề trang chủ), 28 (display). Độ đậm 400 và 600.
- Sentence case cho mọi nhãn. Không viết hoa toàn bộ.

### 1.3 Khoảng cách, bo góc, độ cao, icon

- Thang khoảng cách 4/8/12/16/24/32/48.
- Bo góc: 6 (ô nhập, nút nhỏ), 8 (nút, card nhỏ, popover), 12 (card project), 16 (hộp thoại), full (chip, ghim).
- Độ cao (elevation) 0 đến 4, mỗi mức có vật liệu và bóng riêng, tất cả là token `shadow.*`:

| Mức | Dùng cho | Vật liệu | Bóng |
|---|---|---|---|
| E0 | Nền canvas | `canvas` + lưới chấm | không |
| E1 | Thanh trên, panel cố định | gradient dọc rất nhẹ `panel-top` đến `panel`, viền sáng mép trên | `shadow.e1`; panel dùng thêm `shadow.panel-start/end`, thanh trên dùng `shadow.bar` |
| E2 | Card, frame trên canvas | `surface`, viền `border` | `shadow.e2`; frame dùng `shadow.frame` |
| E3 | Lớp nổi: minimap, thanh nổi, toast | kính mờ | `shadow.e3` |
| E4 | Popover, menu, bảng lệnh, hộp thoại | kính mờ | `shadow.e4` |

- Kính mờ: nền `elevated` ở độ đặc 88% (`glass.alpha`), `backdrop-filter: blur(20px)` (`blur.glass`) và `saturate(1.5)` (`glass.saturate`). Màn che sau hộp thoại: `blur.scrim` 6px.
- Focus: vòng 2 px `accent` cách 2 px, kèm `shadow.focus` (viền loá 6 px, 22% accent). `shadow.glow` chỉ cho nút chính nổi bật và viền chọn frame.
- Icon chrome: **Lucide**, nét 1.5, cỡ 16 trong panel và 20 trên thanh trên. Một bộ duy nhất cho chrome. Không trộn với Material Symbols (bộ đó dành cho thiết kế của app).

### 1.4 Chuyển động

Chỉ animate `transform` và `opacity` (cộng `width`, `height` của overlay khi camera bay). Hover và bấm đổi nền hoặc opacity, không nảy.

| Thành phần | Trigger | Thời lượng (token) | Easing |
|---|---|---|---|
| Hover, bấm, đổi màu nền | Con trỏ | 120 ms (`motion.duration.fast`) | `standard` |
| Panel mở/đóng, nội dung tab, chip trạng thái | Bấm | 160 ms (`base`) | `standard` |
| Thumb của nhóm segmented, hộp thoại và bảng lệnh vào | Bấm, mở | 200 ms (`moderate`) | `spring` |
| Camera bay tới frame, tới ghim | Phím, bấm, bảng lệnh | 240 ms (`camera`) | `standard` (`cubic-bezier(0.2, 0, 0, 1)`) |
| Trượt màn (prototype) | Bấm vùng nhận | 240 ms (`slide`) | `standard` |
| Viền loé khi frame đổi | `frame.changed` | 400 ms (`flash`) | `standard` |
| Popover, menu vào | Mở | 120 ms (`fast`): opacity + dịch 4 px | `standard`; thoát dùng `exit` |
| Tooltip | Rê chuột hoặc focus | trễ 400 ms (`motion.delay.tooltip`), vào 120 ms | `standard` |
| Xoay chờ, shimmer khung chờ | Đang tải | 800 ms (`spin`), 1600 ms (`shimmer`) | tuyến tính, lặp |

- `prefers-reduced-motion`: mọi thời lượng về 0 ms và animation tắt; camera nhảy thẳng tới đích, không bay.
- Test giữ ba ngoại lệ dài hơn 200 ms: camera 240 ms, trượt màn 240 ms, loé 400 ms.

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

Trong lớp phủ Prototype (nhận cả khi focus nằm trong iframe; phím tắt canvas bị chặn khi lớp phủ mở):

| Phím | Việc |
|---|---|
| `P` | Mở Prototype: frame đang chọn, không chọn thì `start` của luồng đầu trong `flows.json`, không có luồng thì frame đầu |
| `←` | Lùi lịch sử (chuyển cảnh ngược) |
| `R` | Về màn đầu |
| `Esc` | Thoát, khôi phục camera và frame đã chọn |

Trong lớp phủ So sánh phiên bản (page Review):

| Phím | Việc |
|---|---|
| `1` / `2` / `3` | Cạnh nhau / Thanh trượt / Khác biệt |
| `←` `→` (`⇧` bước 10%), `Home`, `End` | Dời vạch khi tay nắm Thanh trượt đang focus |
| `Esc` | Đóng, trả focus về nút "So sánh phiên bản" |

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
