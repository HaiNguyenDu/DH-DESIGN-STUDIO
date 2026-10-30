# 05 · Cổng chất lượng

Chất lượng có ba lớp, theo thứ tự rẻ tới đắt:
1. **Bộ kiểm tự động** chạy mỗi lần lưu. Máy bắt được thì người không phải nhìn.
2. **Reviewer agent độc lập** chấm rubric 8 tiêu chí trên ảnh chụp và số đo.
3. **Người** xem trên canvas, ghim góp ý, duyệt cuối.

Luật lấy từ skill `mobile-app-design` (`references/anti-ai-rules.md`, `visual-richness.md`, `platform-layout.md`) và chuẩn WCAG 2.2. Mã luật cố định, không đánh lại số.

## 1. Bộ kiểm tự động

Chạy trong Chromium headless trên DOM đã render, ở đúng kích thước thiết bị (`packages/checks`). Mỗi luật là một module: `id`, `severity`, `run(page, ctx) → Finding[]`. Một `Finding` gồm `rule`, `severity`, `node`, `rect`, `measured`, `expected`, `message`, `fix`.

Mức:
- **Chặn**: không được chuyển "Chờ duyệt" nếu chưa sửa hoặc chưa miễn trừ có lý do.
- **Nên sửa**: hiện cho reviewer; reviewer quyết.
- **Gợi ý**: chỉ thông tin.

### 1.1 Copy

| Mã | Mức | Luật | Cách đo |
|---|---|---|---|
| C-COPY-01 | Chặn | Không có gạch dài "—" hoặc "–" giữa câu | Quét text node |
| C-COPY-02 | Chặn | Không emoji | Regex `\p{Extended_Pictographic}` |
| C-COPY-03 | Nên sửa | Tối đa một dấu "!" mỗi frame | Đếm |
| C-COPY-04 | Nên sửa | Nhãn tiếng Anh viết sentence case | Nhãn ≤ 6 từ mà mọi từ ≥ 4 ký tự đều viết hoa chữ đầu |
| C-COPY-05 | Chặn | Không chữ giữ chỗ: Lorem, TODO, xxx, "Text", "Label", "Title" | Danh sách cấm |
| C-COPY-06 | Nên sửa | Không nhãn song ngữ lặp (`Tiếp tục · Continue`) khi `contentLanguage` chỉ có một | Phát hiện hai vế khác ngôn ngữ ngăn bởi "·" hoặc "/" |
| C-COPY-07 | Nên sửa | Dùng đúng từ trong `glossary.json` | Tìm từ trong `avoid` |
| C-COPY-08 | Chặn | Chữ `data-fixture` khớp `fixtures.json` | So nội dung |
| C-COPY-09 | Nên sửa | Chữ bị cắt hoặc tràn (`scrollWidth > clientWidth` khi không có `text-overflow` chủ đích) | Đo |

### 1.2 Tiếp cận

| Mã | Mức | Luật | Cách đo |
|---|---|---|---|
| C-A11Y-01 | Chặn | Tương phản chữ ≥ 4.5:1; chữ lớn (≥ 24 px, hoặc ≥ 18.66 px đậm 600+) ≥ 3:1 | Hai đường, lấy giá trị xấu nhất (xem dưới bảng) |
| C-A11Y-02 | Chặn | Icon có nghĩa (bỏ icon `aria-hidden="true"`) và viền của control ≥ 3:1 | Như trên. Viền control lấy mẫu vòng 1 đến 2 px ngay bên ngoài control; control không có viền thì so nền của control với nền xung quanh |
| C-A11Y-03 | Chặn | Ô bấm ≥ 48 × 48 dp (Android) / 44 × 44 pt (iOS) | Hộp của `button`, `a`, `[role=button]`, `[data-nav]`, có tính vùng mở rộng bằng padding |
| C-A11Y-04 | Nên sửa | Cỡ chữ ≥ 12 | Đo |
| C-A11Y-05 | Chặn | Nút chỉ có icon phải có `aria-label` | DOM |
| C-A11Y-06 | Nên sửa | Hai ô bấm cách nhau ≥ 8 | Đo |

Cách đo tương phản (C-A11Y-01, C-A11Y-02), theo từng theme (luật chạy ở mọi theme của project):
- **Đường nền phẳng**: màu chữ và màu nền tính từ computed style, nền trộn alpha source-over theo từng lớp tổ tiên và tích `opacity`. Dùng khi dưới chữ chỉ có màu đặc, không cần chụp.
- **Đường ảnh chụp**: khi dưới chữ hoặc icon có ảnh, gradient hay phần tử khác chồng lên, chèn style ẩn chữ (`-webkit-text-fill-color: transparent`), chụp một ảnh full-frame, đọc bằng `pngjs` rồi lấy **min trên mọi điểm ảnh** nằm trong hộp chữ của từng dòng (co 1 px mỗi cạnh). Một dải sáng nhỏ nằm dưới chữ vẫn bị bắt, kể cả khi nền cha tối.
- Tỉ lệ tương phản là giá trị thấp nhất của hai đường. Luật tự viết, không dùng axe-core: ngưỡng target-size của axe là 24 px (thấp hơn 44/48) và tên ligature của icon (`close`) được axe coi là nhãn hợp lệ.

### 1.3 Token và hệ thống

| Mã | Mức | Luật | Cách đo |
|---|---|---|---|
| C-TOK-01 | Chặn | Màu chữ, nền, viền đều là giá trị token | Giá trị tính được so với tập giá trị trong `tokens.css` của theme hiện tại |
| C-TOK-02 | Nên sửa | Padding và gap nằm trên thang khoảng cách | So với `space.*` |
| C-TOK-03 | Nên sửa | Bo góc nằm trong thang | So với `radius.*` |
| C-TOK-04 | Nên sửa | Tối đa 4 cỡ chữ mỗi frame (không tính status bar) | Đếm |
| C-TOK-05 | Nên sửa | Tối đa 3 độ đậm mỗi frame | Đếm |
| C-TOK-06 | Chặn | Một họ font cho chữ (cộng font icon và font số nếu khai báo trong tokens) | Đếm `font-family` thực dùng |
| C-TOK-07 | Chặn | Không dùng `#000000` thuần cho chữ | Đo |
| C-TOK-08 | Nên sửa | Bóng là token `shadow.*` | So |

### 1.4 Phong cách

Các luật C-STYLE-01, C-STYLE-02 và C-STYLE-03 (cấm gradient, blur, glow) **chỉ áp cho app mobile do agent viết**, tức nội dung frame. Chrome của Studio (thanh trên, panel, popover, menu, bảng lệnh, hộp thoại, minimap) được dùng gradient, `backdrop-filter` và viền sáng làm vật liệu, theo mục 1.3 của [02-studio-ux-ui.md](02-studio-ux-ui.md). Bộ kiểm không quét chrome của Studio.

| Mã | Mức | Luật |
|---|---|---|
| C-STYLE-01 | Chặn | Không gradient (`linear-`, `radial-`, `conic-gradient`) |
| C-STYLE-02 | Chặn | Không `backdrop-filter`, `filter`, `mix-blend-mode` |
| C-STYLE-03 | Chặn | Không glow: bóng có độ bão hoà màu > 30% hoặc bán kính lan > 0 với màu nhấn |
| C-STYLE-04 | Chặn | Một bộ icon (Material Symbols Rounded), cùng một kiểu FILL ở cùng tầng |
| C-STYLE-05 | Chặn | Không `transform`, animation ở trạng thái tĩnh; không `::before`/`::after` có nội dung hiển thị |
| C-STYLE-06 | Nên sửa | Diện tích màu nhấn ≤ 10% frame (trừ màn chúc mừng, paywall có miễn trừ) | Đếm điểm ảnh gần màu accent trên ảnh chụp |

### 1.5 Bố cục

| Mã | Mức | Luật |
|---|---|---|
| C-LAYOUT-01 | Chặn | Không phần tử nào tràn ra ngoài frame, trừ trong vùng `.scroll` |
| C-LAYOUT-02 | Chặn | Nội dung không nằm dưới status bar hoặc thanh cử chỉ / home indicator |
| C-LAYOUT-03 | Chặn | Hai ô bấm không chồng lên nhau |
| C-LAYOUT-04 | Nên sửa | Không khoảng trống dọc > 48 không có `data-intentional-space` |
| C-LAYOUT-05 | Nên sửa | Lề trái/phải đúng hằng số khung trong `brief.md` (mặc định 20) |
| C-LAYOUT-06 | Gợi ý | Hành động chính nằm ở nửa dưới màn |
| C-LAYOUT-07 | Nên sửa | Hai frame liền nhau trong một luồng giữ cùng vị trí tiêu đề (lệch ≤ 1 px) | So giữa frame có `data-nav` nối nhau |

### 1.6 Tài nguyên

| Mã | Mức | Luật |
|---|---|---|
| C-ASSET-01 | Chặn | Không ảnh hỏng, không ảnh rỗng |
| C-ASSET-02 | Chặn | Mọi ảnh có dòng trong `SOURCES.json` |
| C-ASSET-03 | Chặn | Không ký tự rơi về font dự phòng (ô vuông): mọi chữ được phủ bởi font khai báo. Đo bằng CDP `CSS.getPlatformFontsForNode` trên từng phần tử lá có chữ: Chặn khi có font ngoài danh sách khai báo mà `glyphCount > 0`. Riêng `.icon` còn đòi tổng `glyphCount` của font khai báo bằng đúng 1 (tên ligature sai như `closee` ra nhiều glyph). Không dùng `document.fonts.check`: nó vẫn trả `true` khi chữ đã rơi về font dự phòng; chỉ dùng để chờ font tải xong |
| C-ASSET-04 | Nên sửa | Ảnh không lớn hơn 2 lần kích thước hiển thị; không nhỏ hơn 1.5 lần (bị vỡ trên màn 2×) |
| C-ASSET-05 | Chặn | Không tài nguyên từ mạng |

### 1.7 Hợp đồng

| Mã | Mức | Luật |
|---|---|---|
| C-CONTRACT-01 | Chặn | `data-node` có ở mọi control, ảnh, khối chữ chính; không trùng trong frame |
| C-CONTRACT-02 | Chặn | `data-nav` trỏ tới frame có thật |
| C-CONTRACT-03 | Chặn | `screen.json` hợp lệ; mọi trạng thái khai báo có file |
| C-CONTRACT-04 | Chặn | Không có thẻ `script` trong file nguồn |
| C-CONTRACT-05 | Nên sửa | Chỉ dùng CSS trong danh sách được phép của 03-design-contract.md mục 6.3 |

### 1.8 Kiểm xuyên màn (chạy cấp project, `studio check --project-wide`)

| Mã | Mức | Luật |
|---|---|---|
| C-XF-01 | Chặn | Cùng `data-fixture` hiện cùng giá trị ở mọi frame |
| C-XF-02 | Nên sửa | Cùng `data-role` có cùng kích thước, bo góc, màu ở mọi frame (lệch ≤ 1 px) |
| C-XF-03 | Nên sửa | Không màn nào bị bỏ rơi: mọi frame có ít nhất một `data-nav` dẫn tới, trừ màn bắt đầu của `flows.json` |
| C-XF-04 | Gợi ý | Cùng một bố cục minh hoạ lặp ở hơn 2 frame (so cấu trúc cây `data-role` của khối minh hoạ) |

### 1.9 Luật không tự động được

Các luật sau chỉ người hoặc reviewer chấm được, nên ghi thẳng vào rubric và lượt audit mồ côi:
- Phần tử mồ côi: chuỗi bước không có đường nối, minh hoạ trông như nút, vòng tiến độ không có cặp số, icon lạ không nhãn, ô giữ chỗ rỗng, thumb slider ở chỗ không kéo được, thang màu không chú thích.
- Hai lối vào cùng một hành động trên một màn.
- Copy sai sự thật hoặc cam kết không giữ được (ví dụ quy định thi đã đổi).
- Độ chân thực: ảnh thật cho nội dung đời thực, card nhiều lớp.

## 2. Vòng tự soi của agent thiết kế (bắt buộc trước khi báo xong)

```
viết/sửa màn
  → studio check <p> --frame S07 --json      (sửa tới khi 0 lỗi Chặn)
  → studio snap <p> --frame S07              (Read ảnh 1×, soi bằng mắt theo mục 1.9)
  → sửa, lặp lại
  → studio status <p> S07 in-review
```
Agent ghi trong báo cáo: số vòng tự soi, lỗi Nên sửa còn lại và lý do giữ.

## 3. Rubric reviewer

Thang 1 đến 5. Mốc chấm để mọi reviewer chấm giống nhau:

| Tiêu chí (khoá JSON) | 2 | 3 | 4 | 5 |
|---|---|---|---|---|
| Thứ bậc và tiêu điểm (`hierarchy`) | Không rõ nhìn đâu trước | Rõ nhưng có hai thứ tranh nhau | Một tiêu điểm, một hành động chính | Như 4, và đọc được nội dung chính trong 3 giây |
| Bố cục, lưới, khoảng cách (`layout`) | Lệch lề, khoảng cách tuỳ hứng | Đúng thang, vài chỗ lệch | Thẳng hàng, đúng hằng số khung, hành động trong vùng ngón cái | Nhịp khoảng cách có chủ đích giữa các nhóm |
| Nhất quán (`consistency`) | Component tự chế lệch hệ thống | Lệch nhẹ với màn chuẩn | Đúng component, token, màn chuẩn | Như 4, và có đóng góp đáng nâng thành component |
| Chống "nhìn như AI làm" (`antiAi`) | Có gradient, glow, emoji hay gạch dài | Không lỗi cứng nhưng copy thừa, badge trang trí | Sạch | Sạch và có cá tính riêng của sản phẩm |
| Đúng đặc tả và UX (`specUx`) | Thiếu trạng thái hoặc luồng sai | Đủ nhưng copy gượng, số liệu lệch | Đủ trạng thái, copy tự nhiên, số khớp | Như 4, và xử lý được ca khó (lỗi, rỗng) tinh tế |
| Đọc được và tiếp cận (`accessibility`) | Có lỗi tương phản hoặc ô bấm nhỏ | Đạt tối thiểu, chữ phụ khó đọc | Đạt AA mọi chữ, ô bấm chuẩn | Như 4, chữ phụ vẫn dễ đọc ngoài trời |
| Chân thực và giàu (`realism`) | Trông như mockup chờ: ô xám, icon trong vòng tròn | Có ảnh nhưng card một lớp | Ảnh thật, card nhiều lớp, đặt cạnh app top không lạc | Như 4, và có chi tiết đời thực đúng ngữ cảnh người dùng |
| Sang, hài hoà (`polish`) | Rẻ | Ổn | Đẹp, đồng bộ | Muốn dùng ngay |

- **PASS** khi mọi tiêu chí ≥ 4 và không còn mục sửa `blocker` mở. Còn lại là **REVISE**.
- Reviewer chỉ nêu lỗi nhìn thấy trong ảnh chụp hoặc số đo của bộ kiểm. Mỗi mục sửa có: phần tử (`node`), vấn đề, đề xuất cụ thể (toạ độ, cỡ, token, copy thay thế), mức.
- Reviewer không sửa thiết kế, không chạm Figma; chỉ ghi `reviews/` qua `studio review submit`.

## 4. Vòng review

1. Lead mở vòng: `studio review start <p> --frames ...` (chỉ frame đang `in-review`).
2. Mỗi nhóm luồng có một reviewer riêng. Reviewer của vòng sau là **cùng agent** (tiếp tục bằng SendMessage) để còn ngữ cảnh.
3. Lead đọc mọi báo cáo, chốt quy tắc chung cho cả app vào `round.json → rules` và `decisions.md`, cập nhật `brief.md`, báo mọi designer.
4. Designer sửa, chạy lại vòng tự soi, trả lời từng mục sửa (`fixed`).
5. Reviewer kiểm lại đúng các mục, đặt `verified`, chấm lại; quy tắc chung vừa đổi thì kiểm hồi quy cả màn đã PASS.
6. Lặp tới khi mọi frame PASS (thường 2 đến 3 vòng).
7. **Lượt audit xuyên màn**: một agent mới, mỗi lượt chỉ soi một loại lỗi trên toàn bộ màn: (a) phần tử mồ côi, (b) màu lệch giữa màn, (c) copy và số liệu lệch giữa màn. Chạy kèm `studio check --project-wide`.
8. Người duyệt trên Studio, frame chuyển `approved`.

## 5. Áp dụng cho chính Studio

Giao diện Studio cũng đi qua mục 3 trước khi code (mốc M0): mockup HTML của trang chủ, canvas có panel, Inspect, Comment, Prototype, Review, ở sáng và tối. Ngoài 8 tiêu chí, chấm thêm:
- **Lùi về sau**: chrome không tranh chú ý với thiết kế trên canvas.
- **Mật độ**: thông tin trong panel gọn như Figma/Linear, không thừa khoảng trống.
- **Bàn phím**: mọi việc chính có phím tắt hiển thị được.
