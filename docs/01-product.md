# 01 · Sản phẩm

## 1. Vấn đề

Thiết kế app bằng agent hiện đang vướng ba chỗ:
- **Dựng thẳng trong Figma qua MCP chậm và hạn chế.** Chữ không tự xuống dòng, không căn giữa được, ảnh phải cắt thành mảnh base64, instance không resize được phần tử con. Agent phải lách nên chất lượng bị kéo xuống.
- **Review rời rạc.** Ảnh chụp nằm rải rác trong thư mục, góp ý gõ trong chat, không biết góp ý nào đã sửa, không so được vòng trước và vòng sau.
- **Mỗi dự án làm lại từ đầu.** Không có chỗ chung cho nhiều workspace, nhiều project, nên quy ước và chất lượng lệch giữa các dự án.

## 2. Mục tiêu

| # | Mục tiêu | Đo bằng |
|---|---|---|
| G1 | Người review thấy thiết kế ngay khi agent vừa sửa | File đổi → frame trên canvas cập nhật trong ≤ 500 ms |
| G2 | Góp ý không phải chép qua lại | 100% góp ý đi từ canvas tới agent qua file/CLI/MCP; agent trả lời và đóng được thread |
| G3 | Agent tự bắt lỗi trước khi người nhìn | Bộ kiểm tự động chạy mỗi lần lưu; màn chỉ được chuyển "chờ duyệt" khi không còn lỗi chặn |
| G4 | Trải nghiệm xem ngang Figma | Pan/zoom 60 fps với 60 frame trên MacBook M1; phím tắt giống Figma |
| G5 | Dùng lại cho mọi dự án | Tạo project mới trong ≤ 30 giây; hợp đồng dữ liệu giống nhau cho mọi project |
| G6 | Chuyển sang Figma ít rủi ro | Xuất `figma-plan.json` chứa cây layer, auto layout, token, để agent Figma dựng lại mà không phải đoán |

## 3. Người dùng

| Vai | Là ai | Cần gì |
|---|---|---|
| **Chủ sản phẩm / reviewer** | Bạn (người), mở Studio trên Mac | Lướt toàn bộ màn, zoom vào chi tiết, bấm thử luồng, ghim góp ý, xem điểm review, biết cái gì đã sửa |
| **Agent thiết kế** | Agent Claude viết HTML/CSS theo hợp đồng | Biết chính xác định dạng, tự chụp, tự chạy bộ kiểm, đọc góp ý, trả lời, đánh dấu đã sửa |
| **Agent reviewer** | Agent độc lập, không sửa thiết kế | Đọc ảnh chụp và số đo, chấm rubric, ghi danh sách sửa có cấu trúc |
| **Agent Figma** | Agent dựng lại trong Figma qua MCP | Kế hoạch dựng có cây layer, kích thước, token, text style |
| **Người xem được chia sẻ** | Đồng nghiệp, khách | Mở link gói tĩnh, xem và bấm thử, không cần cài |

## 4. Phạm vi bản 1

**Có:**
1. Trang chủ: danh sách workspace và project, tạo, đổi tên, lưu trữ (archive).
2. Canvas vô hạn: pan, zoom, section theo luồng, frame theo thiết bị, minimap, nhảy tới frame.
3. Page trong project: Màn hình, Design System, Review (mỗi vòng một page).
4. Live reload từng frame khi file đổi.
5. Inspect: kích thước, khoảng cách tới phần tử khác, màu và token tương ứng, font, tương phản.
6. Comment ghim vào phần tử, có thread, trạng thái mở / đã sửa / không sửa, ai viết (người hay agent).
7. Bộ kiểm tự động theo [05-quality-gates.md](05-quality-gates.md), hiện ngay trên frame và trong panel.
8. Prototype: bấm thử luồng trong khung thiết bị, toàn màn hình.
9. Vòng review: điểm rubric từng màn, verdict, danh sách sửa, so sánh trước/sau (cạnh nhau, thanh trượt, khác biệt điểm ảnh).
10. CLI `studio` và MCP server cho agent.
11. Xuất gói tĩnh để chia sẻ; xuất `figma-plan.json`.
12. Cài thành app trên Dock (PWA), server tự chạy khi đăng nhập.
13. Giao diện Studio có sáng và tối, tiếng Việt là ngôn ngữ chính, chuỗi UI để trong file i18n để thêm tiếng Anh sau.

**Không có (non-goals):**
- Kéo thả, sửa chữ, đổi màu thiết kế trên canvas. Sửa đi qua comment cho agent.
- Nhiều người cùng xem realtime, con trỏ của người khác, tài khoản, phân quyền. Studio là công cụ cá nhân chạy trên máy.
- Đồng bộ đám mây. Muốn đồng bộ thì dùng git của từng project.
- Dựng Figma tự động trong Studio. Studio chỉ xuất kế hoạch; agent Figma dựng.
- Thiết kế web, desktop. Bản 1 chỉ cho khung mobile (Android, iOS), tablet để sau.

## 5. User story và tiêu chí nghiệm thu

Mỗi story có mã để test trong [06-delivery-plan.md](06-delivery-plan.md) tham chiếu.

### Trang chủ và quản lý

- **US-01** Là reviewer, tôi mở Studio và thấy các workspace bên trái, project của workspace đang chọn ở dạng lưới ảnh bìa.
  - Mỗi card có ảnh bìa (frame đầu tiên đã duyệt, chưa có thì frame đầu tiên), tên, nền tảng, số màn, số comment mở, số lỗi chặn, thời gian cập nhật dạng "2 giờ trước".
  - Sắp xếp theo cập nhật gần nhất; lọc theo trạng thái (đang làm, đã lưu trữ).
- **US-02** Tôi tạo project mới bằng một hộp thoại: tên, workspace, nền tảng, thiết bị mặc định, ngôn ngữ. Bấm tạo là có thư mục đúng hợp đồng và mở thẳng canvas trống.
  - Canvas trống hiện hướng dẫn ngắn và câu lệnh để giao cho agent, có nút chép.
- **US-03** Project tạo từ ngoài (agent chạy `studio new-project`) tự xuất hiện trên trang chủ không cần tải lại.

### Canvas

- **US-10** Tôi pan bằng hai ngón trên trackpad, Space + kéo, hoặc nút giữa chuột; zoom bằng chụm ngón, ⌘ + cuộn, ⌘+ / ⌘−. Zoom luôn lấy con trỏ làm tâm.
- **US-11** `⇧1` vừa toàn bộ, `⇧2` vừa frame đang chọn, `⇧0` về 100%. Bấm đúp vào frame là zoom vào frame đó.
- **US-12** Frame có nhãn phía trên: mã và tên ("S07 · Làm bài thi"), chip trạng thái màn (Nháp, Chờ duyệt, Đã duyệt), chấm lỗi kiểm tự động nếu có. Nhãn giữ cỡ chữ cố định trên màn hình khi zoom.
- **US-13** Section theo luồng có tên, frame trạng thái (rỗng, lỗi…) nằm ngay bên phải màn gốc.
- **US-14** `N` / `⇧N` tới frame kế / trước theo thứ tự đọc. `⌘K` mở bảng lệnh, gõ "S07" hoặc "thi thử" để nhảy tới.
- **US-15** Đường dẫn URL giữ vị trí camera và frame đang chọn; gửi link là người khác mở đúng chỗ.
- **US-16** Agent lưu file, frame đó cập nhật tại chỗ, camera không nhảy, có viền nhấp nháy nhẹ một lần báo vừa đổi.

### Inspect

- **US-20** Bật Inspect (`I`), di chuột trên frame thấy viền phần tử và tên `data-node`. Bấm để chọn.
- **US-21** Panel phải hiện: kích thước, vị trí trong frame, padding, gap, bo góc, màu (hex và tên token, hoặc cảnh báo "không phải token"), font, cỡ, độ đậm, line height, tỉ lệ tương phản chữ/nền và mức đạt.
- **US-22** Giữ `⌥` khi đã chọn một phần tử, di chuột sang phần tử khác thấy khoảng cách đỏ giữa hai phần tử, giống Figma.

### Comment

- **US-30** Bấm `C`, bấm vào một chỗ trên frame, gõ góp ý, Enter để gửi. Ghim neo vào phần tử dưới con trỏ, không phải toạ độ chết; layout đổi thì ghim đi theo phần tử.
- **US-31** Thread có trả lời; agent trả lời hiện nhãn "Agent · tên agent". Trạng thái: Mở, Đã sửa (chờ tôi xác nhận), Đã đóng, Không sửa (kèm lý do).
- **US-32** Panel Comment lọc theo trạng thái, frame, người viết; bấm một thread là canvas bay tới ghim.
- **US-33** Ghim mà phần tử neo đã bị xoá thì vẫn hiện tại vị trí cuối biết được, có nhãn "Phần tử đã đổi".

### Bộ kiểm

- **US-40** Mỗi lần frame đổi, bộ kiểm chạy lại cho frame đó trong ≤ 3 giây. Panel Checks liệt kê lỗi theo mức Chặn / Nên sửa / Gợi ý, bấm một lỗi là làm nổi phần tử vi phạm trên canvas.
- **US-41** Frame có lỗi chặn không chuyển được sang "Chờ duyệt" (agent gọi CLI cũng bị từ chối), trừ khi có miễn trừ ghi lý do.

### Prototype

- **US-50** Chọn frame, bấm `P` hoặc nút Chạy thử: mở chế độ toàn màn hình với khung thiết bị, bấm các vùng có liên kết để chuyển màn. `Esc` thoát về đúng chỗ trên canvas.
- **US-51** Bấm vào vùng không có liên kết thì các vùng bấm được loé xanh nhẹ, như Figma.

### Review

- **US-60** Mỗi vòng review là một page. Mỗi màn hiện điểm 8 tiêu chí, verdict, danh sách sửa xếp theo mức.
- **US-61** So sánh trước/sau một màn theo ba kiểu: cạnh nhau, thanh trượt đè, tô màu vùng khác biệt.
- **US-62** Trang tổng quan vòng review: bao nhiêu màn PASS/REVISE, quy tắc chung mới chốt trong vòng.

### Agent

- **US-70** Agent chạy `studio check <project> --frame S07 --json` nhận danh sách lỗi có mã, phần tử, giá trị đo, gợi ý sửa.
- **US-71** Agent chạy `studio snap` nhận ảnh PNG 1x và 2x của frame để tự soi.
- **US-72** Agent chạy `studio comments --status open --json`, sửa, rồi `studio reply <id> "Đã đổi ..." --fixed`.
- **US-73** Mọi lệnh CLI có công cụ MCP tương ứng.

### Chia sẻ và Figma

- **US-80** `studio export static <project>` ra thư mục HTML tĩnh mở được khi không có server: canvas chỉ xem, prototype, comment chỉ đọc.
- **US-81** `studio export figma-plan <project>` ra file mô tả mỗi frame: cây layer theo `data-node`, auto layout (hướng, gap, padding, căn), kích thước, fill theo token, text style, bo góc, bóng, ảnh.

## 6. Thước đo thành công sau 1 tháng dùng

- Dùng cho ít nhất 2 project thật.
- Thời gian trung bình từ khi bạn ghim góp ý tới khi agent báo "Đã sửa" < 15 phút khi agent đang chạy.
- Không còn góp ý nào phải gõ trong chat mà không có ghim tương ứng.
- Bạn đánh giá trải nghiệm xem ≥ 4/5 so với Figma ở phần xem và review.
