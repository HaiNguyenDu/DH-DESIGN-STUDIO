# 03 · Hợp đồng thiết kế

Đây là "API" giữa agent thiết kế và Studio. Studio chỉ hiển thị đúng những gì theo hợp đồng này, bộ kiểm chấm theo hợp đồng này, và bản xuất Figma dựa vào hợp đồng này. **Thay đổi hợp đồng phải tăng `schemaVersion` và có migration.**

Các schema được định nghĩa bằng zod trong `packages/contract`, xuất thêm JSON Schema vào `packages/contract/schemas/*.json` để agent và công cụ ngoài kiểm được.

## 1. Cấu trúc thư mục

```
$STUDIO_HOME/                         mặc định ~/DesignStudio
  studio.json                         cài đặt chung (theme, cổng, thứ tự workspace)
  workspaces/
    starnest/
      workspace.json
      projects/
        hoc-lai-o-to/
          project.json                meta, section, thiết bị
          brief.md                    brief cho agent (theo mẫu của skill mobile-app-design)
          spec.md                     đặc tả BA: danh sách màn, trạng thái, copy
          decisions.md                quy tắc chung đã chốt, nhật ký thay đổi tiền đề
          tokens/                     token theo resolver DTCG 2025.10, nhiều file (mục 7)
            tokens.resolver.json      resolver: sets, modifier theme, resolutionOrder
            tokens.json               token gốc (base), dùng chung mọi theme
            themes/
              light.tokens.json       phần ghi đè cho theme sáng
              dark.tokens.json        phần ghi đè cho theme tối (chỉ có khi project.themes có "dark")
          system/
            tokens.css                SINH RA từ tokens/, không sửa tay
            tokens.contrast.json      SINH RA, tương phản theo từng theme
            base.css                  reset, @font-face, khung frame, status bar, nav bar
            components.css            component dùng chung (tiền tố c-)
            fonts/                    woff2 cục bộ (font chữ + Material Symbols Rounded)
            pages/                    các frame của page Design System
              colors.html
              typography.html
              components.html
            system.json               meta của các page Design System
          screens/
            S07/
              screen.json             meta màn + các trạng thái + miễn trừ
              index.html              frame mặc định
              het-gio.html            frame trạng thái (cùng cấp với index.html)
              screen.css              CSS riêng của màn (tuỳ chọn)
          data/
            fixtures.json             dữ liệu giả dùng chung
            glossary.json             từ ngữ thống nhất
          flows/
            flows.json                luồng có tên cho prototype
          assets/
            images/<vai>/<tên>.jpg
            SOURCES.json              nguồn và giấy phép từng ảnh
          comments/
            <ulid>.json               một file mỗi thread
          reviews/
            round-01/
              round.json
              frames/S07.json         một file mỗi màn trong vòng
              snapshots/S07.png
          exports/                    gói tĩnh, figma-plan.json
          .studio/                    cache của Studio (ảnh chụp, kết quả kiểm). Bỏ qua trong git
          .gitignore                  có sẵn dòng .studio/ và exports/
```

Quy tắc:
- Slug chỉ gồm `a-z0-9-`, sinh từ tên bằng cách bỏ dấu tiếng Việt ("Học lái ô tô" → `hoc-lai-o-to`).
- Frame trạng thái đặt **cùng thư mục và cùng cấp** với `index.html`, để đường dẫn tương đối `../../system/...` giống nhau ở mọi file và gói tĩnh mở bằng `file://` vẫn chạy.
- Mọi file JSON ghi theo kiểu nguyên tử: ghi ra file tạm rồi đổi tên. CLI làm việc này; agent sửa tay thì phải dùng CLI hoặc chấp nhận Studio bỏ qua file hỏng cho tới khi hợp lệ.
- Studio không bao giờ ghi vào `screens/**/*.html`, `*.css`, mọi file trong `tokens/`. Đó là phần của agent thiết kế.

## 2. Mã và định danh

| Thứ | Định dạng | Ví dụ |
|---|---|---|
| Mã màn | `S` + 2 đến 3 chữ số | `S07`, `S112` |
| ID frame mặc định | mã màn | `S07` |
| ID frame trạng thái | `<mã màn>@<slug trạng thái>` | `S07@het-gio` |
| Frame Design System | `DS-<slug>` | `DS-colors` |
| `data-node` | `<mã màn>.<tên camelCase>`, duy nhất trong frame | `S07.optionB`, `S07.primaryCta` |
| Comment, review item | ULID | `01JB3K...` |
| Phiên bản frame | 12 ký tự đầu của sha256 trên nội dung file HTML của frame, `screen.css` và các file trong `system/` mà nó dùng | `a1b2c3d4e5f6` |

## 3. `workspace.json` và `project.json`

```json
{
  "schemaVersion": 1,
  "slug": "starnest",
  "name": "StarNest",
  "createdAt": "2026-10-29T09:00:00+07:00"
}
```

```json
{
  "schemaVersion": 1,
  "id": "01JB3K8W2Q7Y4M5N6P7R8S9T0V",
  "slug": "hoc-lai-o-to",
  "name": "Học lái ô tô",
  "workspace": "starnest",
  "status": "active",
  "platforms": ["android"],
  "devices": ["android-medium"],
  "defaultDevice": "android-medium",
  "contentLanguage": "vi",
  "themes": ["light"],
  "sections": [
    { "id": "onboarding", "name": "Onboarding" },
    { "id": "theory", "name": "Lý thuyết" },
    { "id": "practical", "name": "Sa hình và đường trường" },
    { "id": "signs", "name": "Biển báo và mẹo" },
    { "id": "profile", "name": "Hồ sơ và cài đặt" }
  ],
  "coverFrame": "S03",
  "createdAt": "2026-10-29T09:00:00+07:00",
  "updatedAt": "2026-10-29T09:00:00+07:00"
}
```

- `status`: `active` | `archived`.
- `sections` quyết định thứ tự hàng trên canvas.

## 4. Thiết bị

| ID | Kích thước | Status bar | Đáy | Ô bấm tối thiểu |
|---|---|---|---|---|
| `android-medium` | 412 × 915 dp | 32 | thanh cử chỉ 24 | 48 × 48 |
| `android-compact` | 360 × 800 dp | 32 | thanh cử chỉ 24 | 48 × 48 |
| `ios-standard` | 393 × 852 pt | 54 | home indicator, vùng an toàn 34 | 44 × 44 |
| `ios-pro` | 402 × 874 pt | 62 | home indicator, vùng an toàn 34 | 44 × 44 |
| `ios-se` | 375 × 667 pt | 20 | không có, nút Home | 44 × 44 |

`base.css` có sẵn class `.frame`, `.c-status-bar`, `.c-gesture-bar`, `.c-home-indicator` dùng các biến `--device-*`. `html[data-device]` chọn bộ số.

## 5. `screen.json`

```json
{
  "schemaVersion": 1,
  "code": "S07",
  "name": "Làm bài thi",
  "section": "theory",
  "device": "android-medium",
  "purpose": "Trả lời từng câu của đề thi thử trong thời gian giới hạn",
  "primaryAction": "Chọn đáp án, rồi Câu tiếp",
  "status": "draft",
  "owner": "designer-theory",
  "order": 70,
  "states": [
    { "id": "het-gio", "name": "Hết giờ", "file": "het-gio.html" },
    { "id": "mat-mang", "name": "Mất mạng khi nộp", "file": "mat-mang.html" }
  ],
  "viewport": { "scroll": false },
  "waivers": [
    {
      "rule": "C-TOK-04",
      "frame": "S07",
      "node": "S07.timer",
      "reason": "Đồng hồ cần cỡ số riêng 28, đã duyệt ở decisions.md R4",
      "by": "lead",
      "at": "2026-10-30T10:00:00+07:00"
    }
  ],
  "updatedAt": "2026-10-29T09:00:00+07:00"
}
```

- `status`: `draft` → `in-review` → `changes-requested` | `approved`.
  - Sang `in-review`: CLI và API từ chối nếu còn lỗi Chặn chưa miễn trừ. Phạm vi cổng là **cả màn**: mọi frame (frame chính và từng state trong `states`) × mọi theme của project, không chỉ frame đang xem hay theme đầu. Frame chưa kiểm được (chưa có kết quả, hoặc render lỗi) cũng giữ cổng lại. Miễn trừ khớp theo (`rule`, `frame`, `node`) và áp cho mọi theme; vi phạm không gắn `node` khớp node gốc của frame (`S07@het-gio` → `S07`). Các chuyển trạng thái khác (về `draft`, `changes-requested`) không kiểm gì. Bị chặn thì `screen.json` không đổi.
  - Sang `approved`: chỉ người bấm trong Studio, hoặc reviewer PASS kèm cờ `--approve` mà người đã cho phép trong `studio.json`. Agent (CLI, hoặc API có header `X-Studio-Actor: agent…`) đặt `approved` thì bị từ chối.
  - Màn `approved` mà phiên bản của bất kỳ frame nào đổi (HTML, `screen.css`, file trong `system/` mà frame tham chiếu, `tokens/`) thì tự về `in-review`, ghi lại `updatedAt` và thêm một dòng vào nhật ký `.studio/status-log.jsonl`. Chỉ sửa `screen.json` (ví dụ thêm miễn trừ) thì không kích hoạt.
  - Nhật ký `.studio/status-log.jsonl` mỗi dòng một JSON `{ "at", "screen", "from", "to", "reason": "file-changed", "version" }` (`version` là phiên bản mới của frame đã đổi), chỉ thêm vào cuối. Thư mục `.studio/` là bản sinh, không đưa vào git.
- `order` sắp frame trong section; mặc định lấy số trong mã màn × 10.
- `viewport.scroll: true` khi nội dung dài hơn màn: vùng `.scroll` trong frame cuộn được; Studio có nút "Xem toàn bộ chiều dài" để chụp cả nội dung, có vạch đứt ở mép màn hình thật.

## 6. File HTML của frame

### 6.1 Khung

```html
<!doctype html>
<html lang="vi" data-device="android-medium" data-theme="light">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=412">
  <title>S07 · Làm bài thi</title>
  <link rel="stylesheet" href="../../system/tokens.css">
  <link rel="stylesheet" href="../../system/base.css">
  <link rel="stylesheet" href="../../system/components.css">
  <link rel="stylesheet" href="screen.css">
</head>
<body>
  <main class="frame" data-node="S07" data-role="Frame">
    <div class="c-status-bar" data-node="S07.statusBar" data-role="System/StatusBar"></div>

    <header class="c-top-bar" data-node="S07.topBar" data-role="TopBar">
      <button class="c-icon-button" data-node="S07.close" data-role="IconButton"
              aria-label="Thoát bài thi" data-nav="S06">
        <span class="icon">close</span>
      </button>
      <span class="t-title-sm" data-node="S07.progressLabel">Câu 12 / 30</span>
      <span class="t-label-mono" data-node="S07.timer" data-fixture="exam.timeLeft">14:32</span>
    </header>

    <section class="scroll" data-node="S07.body">
      ...
    </section>

    <footer class="bottom-actions" data-node="S07.actions">
      <button class="c-button c-button--primary" data-node="S07.next"
              data-role="Button/Primary" data-nav="S08">Câu tiếp</button>
    </footer>

    <div class="c-gesture-bar" data-node="S07.gestureBar" data-role="System/GestureBar"></div>
  </main>
</body>
</html>
```

### 6.2 Thuộc tính hợp đồng

| Thuộc tính | Bắt buộc khi | Ý nghĩa |
|---|---|---|
| `data-node` | Mọi phần tử có thể nhìn thấy mà người review có thể muốn góp ý: khối, card, chữ, ảnh, nút | Neo comment, inspect, tên layer Figma |
| `data-role` | Phần tử là component hoặc phần tử hệ thống | Tên component Figma, dạng `Button/Primary`, `Card/Lesson`, `ListRow/Thumb` |
| `data-nav` | Phần tử bấm được dẫn tới màn khác | Mã frame đích (`S08`, `S07@het-gio`) hoặc `back` |
| `data-nav-transition` | Tuỳ chọn | `slide` (mặc định), `slide-up`, `fade`, `none` |
| `data-fixture` | Chữ hoặc số lấy từ dữ liệu giả dùng chung | Đường dẫn trong `fixtures.json`; bộ kiểm so nội dung chữ phải khớp |
| `data-intentional-space` | Khoảng trống dọc > 48 có chủ đích | Bỏ qua luật khoảng trống chết; giá trị là lý do |
| `aria-label` | Nút chỉ có icon | Bộ kiểm yêu cầu |

### 6.3 Luật viết HTML/CSS (để xuất sang Figma được một-một)

Được dùng:

| CSS | Tương đương Figma |
|---|---|
| `display:flex`, `flex-direction`, `gap`, `padding`, `align-items`, `justify-content` | Auto layout: hướng, gap, padding, căn |
| `width`/`height` cố định; `flex:1` hoặc `align-self:stretch`; không đặt kích thước | Fixed / Fill / Hug |
| `display:grid` với `grid-template-columns: repeat(n, 1fr)` và `gap` | Auto layout dạng lưới |
| `position:absolute` trong cha `position:relative` | Absolute position trong auto layout |
| `background-color` bằng token | Fill màu, bind variable |
| `<img>` hoặc `background-image:url()` với `object-fit/background-size: cover` | Image fill, Fill mode |
| `border` (với `box-sizing: border-box`) | Stroke inside |
| `border-radius` từng góc | Corner radius |
| `box-shadow` (thường và `inset`) | Drop shadow, inner shadow |
| `opacity`, `overflow:hidden` | Opacity, Clip content |
| Class chữ `t-*` định nghĩa trong `components.css` | Text style |

Không được dùng (bộ kiểm chặn):
- Gradient, `backdrop-filter`, `filter` (trừ `filter: none`), `mix-blend-mode`.
- `transform` (trừ `none`), animation, transition ở trạng thái tĩnh.
- `::before`/`::after` có `content` hiển thị. Mọi thứ nhìn thấy phải là một phần tử thật để thành layer.
- `text-transform`, nội dung chữ sinh bằng CSS.
- Đơn vị `vw`, `vh`, `%` cho cỡ chữ; media query; `position: sticky` / `fixed` (dùng cấu trúc frame: thanh trên, vùng `.scroll`, vùng đáy).
- Margin âm. Ưu tiên `gap` và `padding`; `margin` chỉ khi không có cách khác.
- Màu, cỡ chữ, khoảng cách, bo góc, bóng gõ trực tiếp. Mọi giá trị đi qua `var(--…)` từ `tokens.css`. Ngoại lệ: kích thước cố định của khối (width/height).
- Script trong frame. Studio tự chèn runtime khi hiển thị; agent không viết JS.
- Tài nguyên từ mạng (CDN, ảnh hotlink). Mọi thứ nằm trong project.

### 6.4 Icon và font

- Một bộ icon cho app: **Material Symbols Rounded**, font woff2 cục bộ trong `system/fonts/`, dùng `<span class="icon">tên_icon</span>`. Cấu hình `FILL`, `wght`, `GRAD`, `opsz` qua class, thống nhất cả app.
- Font chữ đóng gói cục bộ, phải phủ đủ glyph của `contentLanguage` (tiếng Việt cần đủ dấu chồng: ầ, ẫ, ặ, ở, ữ…). Bộ kiểm C-ASSET-03 bắt ký tự rơi về font dự phòng.

## 7. Token: `tokens/` (resolver nhiều file)

Theo **Design Tokens Format Module 2025.10** và **Resolver Module 2025.10**. Chuẩn chỉ có một cách chuẩn để làm theme là Resolver (sets, modifiers, resolutionOrder), nên token chia nhiều file:

| File | Nội dung |
|---|---|
| `tokens/tokens.resolver.json` | Resolver: set `base`, modifier `theme` (`default`, `contexts` `light` / `dark`), `resolutionOrder`. Có `$extensions["studio.contract"].schemaVersion` |
| `tokens/tokens.json` | Token gốc dùng chung mọi theme: bảng màu thô (`color.neutral.*`, `color.orange.*`…), `space.*`, `radius.*`, `shadow.*`, `type.*`. Có `$extensions["studio.pairs"]` |
| `tokens/themes/light.tokens.json` | Token màu theo vai (`color.bg.*`, `color.text.*`, `color.border.*`, `color.accent.*`, `color.success.*`, `color.error.*`) cho theme sáng, thường là alias tới bảng màu thô |
| `tokens/themes/dark.tokens.json` | Như trên cho theme tối. Chỉ có khi `project.themes` có `"dark"` |

Tập con chặt của hợp đồng v1 (`schemaVersion` 1):
- Màu: `colorSpace: "srgb"`, `components` và `hex` bắt buộc và phải khớp nhau. Kích thước: `dimension` đơn vị `px`. Mọi token có `$type`.
- Alias dạng `{color.neutral.900}`.
- Các `contexts` của modifier `theme` phải đúng bằng `project.themes`; `default` thuộc `project.themes`; project một theme không khai modifier.
- Mọi file theme có cùng tập đường dẫn và cùng `$type`, để theme nào cũng đủ token.

Ví dụ `tokens/tokens.resolver.json`:

```json
{
  "$schema": "https://www.designtokens.org/schemas/2025.10/resolver.json",
  "version": "2025.10",
  "sets": { "base": { "sources": [{ "$ref": "tokens.json" }] } },
  "modifiers": {
    "theme": {
      "default": "light",
      "contexts": {
        "light": [{ "$ref": "themes/light.tokens.json" }],
        "dark":  [{ "$ref": "themes/dark.tokens.json" }]
      }
    }
  },
  "resolutionOrder": [{ "$ref": "#/sets/base" }, { "$ref": "#/modifiers/theme" }],
  "$extensions": { "studio.contract": { "schemaVersion": 1 } }
}
```

Ví dụ `tokens/themes/light.tokens.json` (rút gọn); file `dark` cùng đường dẫn, khác giá trị:

```json
{
  "color": {
    "bg": {
      "canvas":  { "$type": "color", "$value": "{color.neutral.100}" },
      "surface": { "$type": "color", "$value": "{color.neutral.0}" }
    },
    "text": {
      "primary":   { "$type": "color", "$value": "{color.neutral.900}" },
      "secondary": { "$type": "color", "$value": "{color.neutral.600}" }
    },
    "accent": { "default": {}, "pressed": {}, "soft": {}, "text": {} },
    "success": { "fill": {}, "icon": {}, "subtle": {}, "text": {} },
    "error":   { "fill": {}, "icon": {}, "subtle": {}, "text": {} }
  }
}
```

Ví dụ phần dùng chung trong `tokens/tokens.json`:

```json
{
  "color": { "neutral": { "100": { "$type": "color", "$value": { "colorSpace": "srgb", "components": [0.965, 0.957, 0.941], "hex": "#F6F4F0" } } } },
  "space":  { "4": { "$type": "dimension", "$value": { "value": 4, "unit": "px" } } },
  "radius": { "md": { "$type": "dimension", "$value": { "value": 16, "unit": "px" } } },
  "shadow": { "card": { "$type": "shadow", "$value": [] } },
  "type":   { "title-lg": { "$type": "typography", "$value": {} } }
}
```

- Nhóm bắt buộc: `color.bg.*`, `color.text.*`, `color.border.*`, `color.accent.*`, `color.success.*`, `color.error.*`, `space.*`, `radius.*`, `shadow.*`, `type.*`.
- `studio tokens build` gộp file trước, resolve alias sau, theo từng theme, rồi sinh `system/tokens.css`: biến giống nhau ở mọi theme đặt ở `:root`, biến khác nhau đặt ở `:root[data-theme="light"]` và `:root[data-theme="dark"]`, giá trị đã resolve (không có `var()` chéo). `color.text.primary` → `--color-text-primary`. **Tên biến Figma dùng cùng đường dẫn với dấu "/"**: `color/text/primary`. Một nguồn, ba nơi dùng.
- `studio tokens build` cũng sinh `system/tokens.contrast.json`: tương phản của mọi cặp chữ/nền khai báo ở `$extensions["studio.pairs"]` trong `tokens/tokens.json`, **theo từng theme** (trộn alpha source-over trước, rồi áp WCAG 2.2), để bộ kiểm và trang Design System hiện số thật.
- Figma free không tạo được mode; light/dark thành 2 mode biến khi dùng gói Professional trở lên.

## 8. Dữ liệu giả và từ ngữ

`data/fixtures.json`:
```json
{
  "user": { "name": "Minh Anh", "licenseClass": "B", "examDate": "2026-12-12" },
  "progress": { "theoryDone": 412, "theoryTotal": 600, "streakDays": 9 },
  "exam": { "questions": 30, "minutes": 20, "passScore": 27, "timeLeft": "14:32" }
}
```
- Chữ có `data-fixture="progress.theoryDone"` phải chứa đúng giá trị (cho phép định dạng số theo locale: `412`, `1.204`).
- Số liệu quy định nghiệp vụ (số câu, điểm đạt) lấy từ fixtures, không gõ thẳng.

`data/glossary.json`:
```json
{
  "terms": [
    { "use": "chuỗi ngày học", "avoid": ["streak", "chuỗi streak"] },
    { "use": "câu điểm liệt", "avoid": ["câu liệt", "câu chết"] }
  ]
}
```

## 9. Ảnh: `assets/SOURCES.json`

```json
[
  {
    "file": "images/cover/sa-hinh-1.jpg",
    "role": "cover",
    "url": "https://unsplash.com/photos/...",
    "author": "Tên tác giả",
    "license": "Unsplash License",
    "retrievedAt": "2026-10-29",
    "notes": "Cắt 4:3, tông ấm"
  }
]
```
- Mọi file trong `assets/images/` phải có dòng tương ứng (C-ASSET-02).
- Ảnh tối đa 2 lần kích thước hiển thị, JPEG chất lượng 80 hoặc WebP. Kích thước theo vai: cover 4:3 hoặc 16:9, thumbnail 1:1, avatar 1:1.

## 10. Prototype: `flows/flows.json`

```json
{
  "flows": [
    { "id": "mock-exam", "name": "Thi thử một đề", "start": "S06", "description": "Từ trang Lý thuyết tới kết quả và ôn câu sai" }
  ]
}
```
Liên kết nằm trong HTML qua `data-nav`. `flows.json` chỉ là điểm bắt đầu có tên cho menu Chạy thử.

## 11. Comment: `comments/<ulid>.json`

```json
{
  "schemaVersion": 1,
  "id": "01JB4A...",
  "project": "starnest/hoc-lai-o-to",
  "frame": "S07",
  "frameVersion": "a1b2c3d4e5f6",
  "anchor": {
    "node": "S07.next",
    "offset": { "x": 0.62, "y": 0.40 },
    "framePoint": { "x": 255, "y": 842 },
    "textQuote": "Câu tiếp"
  },
  "status": "open",
  "createdBy": { "kind": "human", "name": "Hải" },
  "createdAt": "2026-10-29T10:12:00+07:00",
  "messages": [
    { "id": "01JB4A...", "author": { "kind": "human", "name": "Hải" }, "body": "Nút này nên ghi rõ \"Câu 13\" để biết đang đi đâu", "at": "2026-10-29T10:12:00+07:00" },
    { "id": "01JB4B...", "author": { "kind": "agent", "name": "designer-theory" }, "body": "Đã đổi thành \"Câu 13\", giữ nút full chiều ngang", "at": "2026-10-29T10:20:00+07:00" }
  ],
  "resolution": {
    "status": "fixed",
    "by": { "kind": "agent", "name": "designer-theory" },
    "at": "2026-10-29T10:20:00+07:00",
    "frameVersion": "f6e5d4c3b2a1"
  }
}
```

- `status`: `open` | `fixed` | `closed` | `wontfix`. Agent chỉ đặt được `fixed` hoặc `wontfix` (kèm lý do); chỉ người đặt `closed`.
- Neo (`createAnchor` và `resolveAnchor` trong `packages/contract/src/anchor.ts`, dùng chung cho app, server và runtime; không phụ thuộc DOM). Mọi toạ độ ở hệ toạ độ của frame (px, gốc ở góc trên trái frame).
  - Tạo: `node` là `data-node` gần nhất dưới con trỏ; `framePoint` là điểm bấm; `offset` là tỉ lệ của `framePoint` trong hộp của node, kẹp vào [0, 1] (hộp rỗng thì 0). `textQuote` là chữ của node, gộp mọi dãy khoảng trắng thành một dấu cách, cắt hai đầu, **giới hạn 80 ký tự**; node không có chữ thì bỏ trường này.
  - Giải, theo thứ tự: (1) `node` còn trong frame thì điểm = góc hộp + `offset` × cỡ hộp; (2) không thấy node thì tìm phần tử `data-node` có chữ (đã chuẩn hoá và cắt 80 ký tự như trên) **bằng đúng** `textQuote`, lấy phần tử đầu tiên theo thứ tự tài liệu, và dùng cùng `offset`; (3) vẫn không thấy thì dùng `framePoint` và gắn cờ "Phần tử đã đổi" (`changed: true`).
  - Giải ở hai nơi cho cùng một kết quả: runtime trong iframe đang chạy (hộp từ DOM thật) và server (hộp từ bản đồ node `.studio/nodes/...` của phiên bản và theme hiện tại, khi frame chưa có iframe). Ghim ưu tiên kết quả của iframe, chưa có thì dùng kết quả của server, chưa có bản đồ node thì dùng `framePoint`.
  - Giới hạn: `textQuote` chỉ so khớp chính xác, nên chữ đổi dù một ký tự thì bước (2) không khớp; chữ trùng ở nhiều phần tử thì lấy cái đầu tiên; ghim theo chữ không phân biệt phần tử cùng chữ. Chữ dài quá 80 ký tự được so khớp bằng 80 ký tự đầu.

## 12. Review

`reviews/round-01/round.json`:
```json
{
  "schemaVersion": 1,
  "round": 1,
  "status": "open",
  "startedAt": "2026-10-30T09:00:00+07:00",
  "frames": ["S01", "S02", "S07", "S07@het-gio"],
  "rules": [
    { "id": "R1", "text": "Hai nút ở đáy: nút chính ở trên, nút phụ dạng ghost ở dưới", "scope": "app" }
  ]
}
```

`reviews/round-01/frames/S07.json`:
```json
{
  "frame": "S07",
  "frameVersion": "a1b2c3d4e5f6",
  "reviewer": "reviewer-theory",
  "scores": {
    "hierarchy": 4, "layout": 3, "consistency": 4, "antiAi": 5,
    "specUx": 3, "accessibility": 4, "realism": 3, "polish": 3
  },
  "verdict": "REVISE",
  "fixes": [
    {
      "id": "F1",
      "severity": "blocker",
      "node": "S07.timer",
      "problem": "Đồng hồ dùng màu đỏ khi còn 14 phút, gây hoảng không cần thiết",
      "proposal": "Màu text.secondary; chỉ đổi sang error.text khi còn dưới 2 phút, kèm icon timer",
      "status": "open"
    }
  ],
  "notes": "Thứ bậc tốt, vùng ngón cái đúng"
}
```
- `severity`: `blocker` | `should` | `polish`. `status`: `open` | `fixed` | `verified`.
- Verdict tính lại được: `PASS` khi mọi điểm ≥ 4 và không còn `blocker` mở.
- `studio review snapshot` chép ảnh chụp từng frame của vòng vào `snapshots/` để so sánh về sau không phụ thuộc cache.

## 13. Xuất Figma: `exports/figma-plan.json`

Sinh từ DOM đã render (Playwright), không đoán từ CSS nguồn.

```json
{
  "schemaVersion": 1,
  "project": "starnest/hoc-lai-o-to",
  "variables": [ { "name": "color/text/primary", "type": "COLOR", "modes": { "light": "#1F1D1A" } } ],
  "textStyles": [ { "name": "title/lg", "fontFamily": "Be Vietnam Pro", "fontWeight": 600, "fontSize": 24, "lineHeight": 32 } ],
  "effectStyles": [ { "name": "shadow/card", "effects": [] } ],
  "frames": [
    {
      "id": "S07",
      "name": "S07 · Lý thuyết · Làm bài thi",
      "page": "App Screens",
      "position": { "x": 0, "y": 1200 },
      "size": { "w": 412, "h": 915 },
      "tree": {
        "node": "S07",
        "type": "FRAME",
        "layout": { "mode": "VERTICAL", "gap": 0, "padding": [0, 0, 0, 0], "primaryAlign": "MIN", "counterAlign": "STRETCH" },
        "fill": { "variable": "color/bg/canvas" },
        "children": [
          {
            "node": "S07.next",
            "type": "INSTANCE",
            "component": "Button/Primary",
            "bounds": { "x": 20, "y": 819, "w": 372, "h": 56 },
            "sizing": { "h": "FILL", "v": "FIXED" },
            "overrides": { "label": "Câu 13" }
          }
        ]
      }
    }
  ],
  "images": [ { "file": "assets/images/cover/sa-hinh-1.jpg", "usedBy": ["S03.heroImage"] } ],
  "warnings": [ "S12.chart: phần tử absolute chồng lên auto layout, kiểm lại khi dựng" ]
}
```

## 14. Quy tắc cho nhiều agent làm cùng lúc

- Mỗi agent thiết kế chỉ ghi vào thư mục màn được giao (`screens/<mã>/`). `system/` và `tokens/` chỉ lead sửa.
- Comment và review item là file riêng, không bao giờ sửa file của người khác ngoài việc thêm message hoặc đổi `resolution` qua CLI.
- Studio theo dõi file; đọc lỗi (JSON hỏng, HTML dở) thì giữ bản hợp lệ gần nhất và báo trong panel Thông tin.
