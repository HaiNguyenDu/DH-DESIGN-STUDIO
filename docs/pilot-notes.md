# Ghi chú pilot "Học lái ô tô" (hoc-lai-o-to)

Ngày chạy: 30/10/2026. Nhánh: `program/design-studio-1aib`.

Kết quả: đạt. 0 lỗi Chặn ở cả hai theme, không dùng miễn trừ, S03 và S07 đã ở `in-review`, mọi file JSON qua schema, canvas hiện đúng ở sáng và tối.

CLI chạy bằng `node packages/cli/dist/bin.js …` (gọi tắt `studio` bên dưới), sau `npm install` và `npm run prepare:dist`.

## Workspace và project

- `STUDIO_HOME`: không đặt, dùng mặc định `~/DesignStudio`.
- Lần chạy đầu, `~/DesignStudio` chưa tồn tại và không có workspace nào (`ls ~/DesignStudio/workspaces/*/workspace.json` → `no matches found`), nên pilot dừng theo AC1 (P1).
- Sau đó chủ sản phẩm quyết workspace slug `starnest`, tên "StarNest". Tôi tạo bằng `studio workspace create starnest --name "StarNest"` (thoát 0). CLI tự tạo `~/DesignStudio/workspaces/starnest/` cùng các thư mục cha, nên việc thiếu thư mục gốc không phải chỗ vướng.
- Cách chọn: sau khi tạo, `ls ~/DesignStudio/workspaces/*/workspace.json` chỉ có `starnest`, slug bắt đầu bằng `starnest`, nên chọn nó.
- Project: `~/DesignStudio/workspaces/starnest/projects/hoc-lai-o-to`, tạo bằng `studio project create starnest/hoc-lai-o-to --name "Học lái ô tô" --platform android --device android-medium --lang vi` (thoát 0).

## Những gì đã dựng (dữ liệu nằm ngoài repo)

| Phần | File | Cách làm |
|---|---|---|
| Section | `project.json`: `home` (Trang chủ), `theory` (Lý thuyết), `coverFrame` S03 | Sửa tay, vì CLI chưa có lệnh (P3) |
| Token | `tokens/tokens.resolver.json`, `tokens/tokens.json`, `tokens/themes/light.tokens.json`, `tokens/themes/dark.tokens.json` | Viết tay (sinh bằng script JSON thuần, không gọi packages/core). `studio tokens build starnest/hoc-lai-o-to --json` thoát 0; `system/tokens.css` có `:root[data-theme="light"]` và `:root[data-theme="dark"]`; `system/tokens.contrast.json` có 18 cặp cho mỗi theme, đều đạt |
| Design System | `system/system.json` (3 page), `system/pages/colors.html`, `typography.html`, `components.html` (DS-colors, DS-typography, DS-components), `system/components.css`, `system/fonts/` (Inter latin + vietnamese, Material Symbols Rounded) | Viết tay. Bảng tương phản của DS-colors sinh từ `tokens.contrast.json` |
| Màn | `screens/S03` (Trang chủ, section home, state `mat-mang`), `screens/S07` (Làm bài thi, section theory, state `het-gio`) | `studio screen create … S03 --name "Trang chủ" --section home --state mat-mang:"Mất mạng"` và `… S07 --name "Làm bài thi" --section theory --state het-gio:"Hết giờ"`, rồi viết HTML và thêm purpose, primaryAction, owner, order vào screen.json |
| Dữ liệu | `data/fixtures.json` (B, 600, 30, 20, 27, criticalQuestions 1, timeLeft 14:32), `data/glossary.json` | Viết tay theo research r5 |
| Quyết định | `decisions.md`: nguồn số liệu, hạn 01/03/2027, nhật ký vòng tự soi | Viết tay |

Đã kiểm:
- project.json, screen.json của S03 và S07, system.json, fixtures.json, glossary.json, 4 file token và tokens.contrast.json đều qua schema của `@studio/contract`.
- Hai theme có cùng tập đường dẫn và đủ 10 nhóm bắt buộc.
- Mọi số quy định trên màn nằm trong phần tử có `data-fixture`.
- HTML của các màn và trang DS không có "B2", "thi mô phỏng", thẻ `script` hay URL mạng.

## Vòng tự soi (AC8, AC9)

Chi tiết từng vòng theo frame × theme nằm trong `decisions.md` của project (mục "Nhật ký vòng tự soi"). Lệnh mỗi vòng: `studio check starnest/hoc-lai-o-to --json`. Từ vòng 5 có thêm `studio snap starnest/hoc-lai-o-to --frame <mã> --json` cho 7 frame, rồi soi ảnh.

| Vòng | Block / Should / Hint | Mã thoát | Đã sửa sau vòng |
|---|---|---|---|
| 1 | 63 / 26 / 2 | 2 | Chip thông tin đổi sang Tag, bỏ "≥", sửa data-node trùng, gap thanh tab, dòng phụ DS, `data-intentional-space`. 12 lỗi C-LAYOUT-03 là bắt oan, đã sửa bộ kiểm (P5) |
| 2 | 3 / 8 / 2 | 2 | 3 lỗi C-A11Y-01/02 theme tối là bắt oan, đã sửa bộ kiểm (P6) |
| 3 | 0 / 8 / 2 | 0 | Thanh trên trang DS dùng `c-top-bar--plain` |
| 4 | 0 / 2 / 2 | 0 | Không sửa. Ảnh snap chưa soi được (P14) |
| 5 | 0 / 2 / 2 | 0 | Soi 14 ảnh snap (7 frame × 2 theme). Nhãn `S03.statPassLabel` bị ngắt dòng lẻ "câu đúng để / đạt", đổi thành "câu cần đúng", snap lại vẫn ngắt, rồi đổi thành "câu để đạt" |
| 6 | 0 / 2 / 2 | 0 | Snap lại S03 và S03@mat-mang ở cả hai theme: nhãn vừa một dòng. Không còn việc phải sửa |

Theo frame × theme ở vòng 6 (block/should/hint):

| Frame | Sáng | Tối |
|---|---|---|
| S03 | 0/0/1 | 0/0/0 |
| S03@mat-mang | 0/0/0 | 0/0/0 |
| S07 | 0/1/0 | 0/0/0 |
| S07@het-gio | 0/0/0 | 0/0/0 |
| DS-colors | 0/0/0 | 0/0/0 |
| DS-typography | 0/1/0 | 0/0/0 |
| DS-components | 0/0/1 | 0/0/0 |

Nên sửa và Gợi ý còn lại (giữ có lý do, ghi trong decisions.md): C-LAYOUT-05 `S07.rulesText` (chữ đứng sau icon), C-TOK-04 DS-typography (trang mẫu chữ phải hiện đủ 6 cỡ), C-LAYOUT-06 `S03.startExam` và `DS-components.buttonPrimary`.

Kết quả cuối:
- AC8: `studio check starnest/hoc-lai-o-to --json` thoát 0, `counts` = `{"block":0,"should":2,"hint":2}`, không có khoá `errors`. `studio check starnest/hoc-lai-o-to --frame <mã> --theme light|dark --json` thoát 0 cho cả 14 tổ hợp (S03, S03@mat-mang, S07, S07@het-gio, DS-colors, DS-typography, DS-components × light, dark), mỗi tổ hợp block 0.
- 3 frame DS có trong kết quả check: DS-typography và DS-components có finding trong `findings`. DS-colors không có finding nên không xuất hiện (P7), đã chứng minh được kiểm bằng `--frame DS-colors --theme light|dark` (thoát 0).
- Số miễn trừ đã dùng: 0. `waivers` của S03 và S07 đều rỗng.
- AC9: `studio status starnest/hoc-lai-o-to S03 in-review --json` và `… S07 in-review --json` đều thoát 0. `screens/S03/screen.json` và `screens/S07/screen.json` có `"status": "in-review"`. Có 2 vòng check → snap → sửa (vòng 5 và 6).

## Kiểm schema (AC10)

Lệnh: `node /tmp/pilot-validate.mjs <repo> ~/DesignStudio/workspaces/starnest/projects/hoc-lai-o-to`, thoát 0.

```js
// Kiểm mọi file JSON của project pilot bằng schema đã xuất của @studio/contract.
// Dùng: node /tmp/pilot-validate.mjs <repo> <project-dir>
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [repo, dir] = process.argv.slice(2);
const { fileSchemas } = await import(pathToFileURL(join(repo, 'packages/contract/dist/index.js')).href);

const targets = [
  ['project', 'project.json'],
  ['system', 'system/system.json'],
  ['fixtures', 'data/fixtures.json'],
  ['glossary', 'data/glossary.json'],
  ['flows', 'flows/flows.json', true],
  ['sources', 'assets/SOURCES.json', true],
  ['tokens-base', 'tokens/tokens.json'],
  ['tokens-resolver', 'tokens/tokens.resolver.json'],
  ['tokens-contrast', 'system/tokens.contrast.json'],
  ...readdirSync(join(dir, 'tokens/themes')).filter((f) => f.endsWith('.json')).map((f) => ['tokens-theme', `tokens/themes/${f}`]),
  ...readdirSync(join(dir, 'screens')).map((s) => ['screen', `screens/${s}/screen.json`]),
];

let failed = 0;
for (const [schema, rel, optional] of targets) {
  const file = join(dir, rel);
  if (!existsSync(file)) {
    if (optional) { console.log(`SKIP ${rel} (không có)`); continue; }
    console.log(`FAIL ${rel}: thiếu file`); failed++; continue;
  }
  const r = fileSchemas[schema].safeParse(JSON.parse(readFileSync(file, 'utf8')));
  if (r.success) console.log(`OK   ${rel} (${schema})`);
  else { failed++; console.log(`FAIL ${rel} (${schema})`, JSON.stringify(r.error.issues)); }
}
console.log(failed ? `${failed} file lỗi` : 'Tất cả file qua schema');
process.exit(failed ? 1 : 0);
```

Kết quả: OK cho project.json, system/system.json, data/fixtures.json, data/glossary.json, tokens/tokens.json, tokens/tokens.resolver.json, system/tokens.contrast.json, tokens/themes/light.tokens.json, tokens/themes/dark.tokens.json, screens/S03/screen.json, screens/S07/screen.json. Project không có `flows/flows.json` và `assets/SOURCES.json` (không dùng ảnh, chưa có luồng prototype), nên bỏ qua.

Server đọc project không lỗi (khi server ở mục AC11 đang chạy):
- `curl -s http://127.0.0.1:4317/api/projects/starnest/hoc-lai-o-to/canvas`: `errors: []`, `themes: ["light","dark"]`, 2 page (design 4 frame, system 3 frame), không frame nào có `error`.
- `curl -s http://127.0.0.1:4317/api/workspaces/starnest/projects`: `unreadable: false`, `errors: []`, `blockingErrors: 0`.
- Log server (`npm run dev:server`) không có dòng lỗi nào, tức không phát `project.error`.

## Canvas sáng/tối (AC11)

- Server: `npm run dev:server`, không đặt `STUDIO_HOME` (mặc định `~/DesignStudio`), nghe 4317 và 4318. Giao diện web: `STUDIO_WEB_PORT=5199 npm run dev`, vì cổng 5173 mặc định đang bị một tiến trình khác trên máy chiếm (không liên quan tới pilot).
- Script Playwright ngoài repo: `node /tmp/pilot-canvas.mjs <repo> http://127.0.0.1:5199 http://127.0.0.1:4317 ~/DesignStudio/pilot-shots`, thoát 0. Với mỗi theme và mỗi page (Màn, Design system), script mở `/starnest/hoc-lai-o-to?z=…&cx=…&cy=…&theme=<theme>` (page Design system chọn qua ô chọn page trên topbar, xem P15). Script chờ đủ số `.frame-slot` có `img` hoặc `iframe` đã nạp, rồi kiểm: không có `.frame-slot--error`, `src` chứa `theme=<theme>`. Nó chụp từng frame, rồi so màu nền (màu nhiều nhất) và màu chữ (màu nhiều nhất trong các điểm lệch sáng độ trên 0.75 so với nền) giữa hai theme.
- Kết quả: cả 7 frame (S03, S03@mat-mang, S07, S07@het-gio, DS-colors, DS-typography, DS-components) hiện dạng iframe ở cả hai theme, không có khung lỗi. Nền sáng ~0.97 → tối 0.06–0.12, chữ sáng 0.09 → tối 0.85–0.97 (độ sáng tương đối 0–1).
- Ảnh chụp: `~/DesignStudio/pilot-shots/`, gồm `canvas-design-light.png`, `canvas-design-dark.png`, `canvas-system-light.png`, `canvas-system-dark.png` và `<frame>.<theme>.png` cho 7 frame × 2 theme. Đã xem ảnh canvas: frame đổi theme theo công tắc Theme app, còn chrome của Studio giữ theme riêng.
- Ảnh `studio snap`: đã xem bản 1x của 7 frame × 2 theme. Để đọc được ảnh, tôi chụp với `--out` vào một thư mục tạm trong worktree, xem xong thì xoá (P14). Font tiếng Việt và icon hiện đủ, nền và chữ đổi theo theme, không có chữ tràn. Lỗi thấy được duy nhất là nhãn ngắt dòng lẻ ở S03 (đã sửa ở vòng 5).
- Đã tắt server và vite sau khi xong (không còn `~/DesignStudio/server.json`, cổng 4317 không trả lời).

## Bảng chỗ vướng

| Mã | Mô tả | Lệnh hoặc mục hợp đồng | Mức độ | Đề xuất | Trạng thái |
|---|---|---|---|---|---|
| P1 | Lần chạy đầu chưa có workspace nào trong `STUDIO_HOME` mặc định (`~/DesignStudio` chưa tồn tại), pilot không tự đặt tên được. | AC1; `ls ~/DesignStudio/workspaces/*/workspace.json` | Chặn (môi trường) | Người chọn slug và tên workspace. | Đã xử lý: chủ sản phẩm chọn `starnest` / "StarNest", tạo bằng CLI |
| P2 | Không có lệnh liệt kê workspace. `studio workspace` chỉ có `create`, phải `ls` thư mục. | `studio workspace --help` | Nên sửa | Thêm `studio workspace list --json`. | Đã xác nhận khi chạy thật, chỉ ghi |
| P3 | `studio project create` không có `--theme` và `--section`. Project mới có `sections: []`, nên `screen create` báo lỗi nếu không sửa tay project.json trước. | `studio project create --help`; docs/03 mục 3 | Nên sửa | Thêm `--themes <list>` và `--section <id:name>` (lặp lại được), hoặc lệnh `studio project section add`. | Đã xác nhận khi chạy thật, chỉ ghi |
| P4 | Scaffold project chỉ có project.json, token mẫu, tokens.css, tokens.contrast.json, base.css, .gitignore. Không có system.json, system/pages, components.css, system/fonts, data/fixtures.json, data/glossary.json, decisions.md. Token mẫu dùng `system-ui`, không có font cục bộ. | `studio project create`; docs/03 mục 1 | Gợi ý | Scaffold thêm khung rỗng hợp lệ theo schema và bộ font cục bộ mặc định. | Đã xác nhận khi chạy thật (liệt kê file sau khi tạo), chỉ ghi |
| P5 | C-LAYOUT-03 bắt oan: nút nằm trong `.scroll` nhưng bị cuộn khuất dưới thanh tab hay thanh đáy vẫn bị tính là chồng lên nút của thanh đó, vì luật dùng hộp đầy đủ, không cắt theo vùng cuộn. S03 và S03@mat-mang có 12 lỗi Chặn oan. | `studio check`; docs/05 mục 1.5 C-LAYOUT-03 | Chặn (bộ kiểm cho kết quả sai) | Chỉ so phần ô bấm còn nhìn thấy sau khi cắt theo các tổ tiên có `overflow` khác `visible`. | Đã sửa, có test hồi quy (xem dưới) |
| P6 | C-A11Y-01 và C-A11Y-02 bắt oan ở cùng tình huống: đường ảnh chụp lấy cả điểm ảnh của thanh tab đè lên phần chữ hoặc viền đã cuộn khuất. S03 theme tối báo chữ 3.9:1 và viền 2.13:1 ở hàng "Biển báo đường bộ". | `studio check`; docs/05 mục 1.2 | Chặn (bộ kiểm cho kết quả sai) | Chỉ lấy mẫu điểm ảnh trong vùng nhìn thấy của tổ tiên cắt. Chữ khuất hẳn thì dùng đường nền phẳng; control khuất hẳn thì bỏ qua đo viền. | Đã sửa, có test hồi quy (xem dưới) |
| P7 | `studio check --json` chỉ in `findings` và `counts`, không liệt kê frame đã kiểm. Frame không có lỗi không xuất hiện trong kết quả. Muốn chứng minh DS-colors đã được kiểm phải chạy `--frame DS-colors` (thoát 0, findings rỗng), đối chiếu với frame không có thật (`FRAME_NOT_FOUND`, thoát 3). | `studio check`; docs/04 bảng CLI | Nên sửa | Thêm `frames: [{ id, themes, version }]` vào kết quả. | Đã xác nhận, chỉ ghi |
| P8 | Chưa có `--project-wide` và các luật C-XF (docs/05 mục 1.8). `--project-wide` báo `unknown option`. docs/04 đã ghi là chưa làm, docs/06 xếp vào mốc sau. | `studio check --project-wide` | Gợi ý | Làm theo kế hoạch ở docs/06. | Đã xác nhận, chỉ ghi |
| P9 | `studio snap` bắt buộc `--frame`, không chụp được cả project trong một lệnh (phải chạy 7 lần). | `studio snap --help` | Gợi ý | Mặc định chụp mọi frame như `studio check`. | Đã xác nhận, chỉ ghi |
| P10 | `studio screen create` không nhận `purpose`, `primaryAction`, `owner`, `order` (docs/03 mục 5), phải sửa tay screen.json. | `studio screen create --help` | Gợi ý | Thêm các tuỳ chọn tương ứng. | Đã xác nhận, chỉ ghi |
| P11 | Hợp đồng chưa nói rõ khai `@font-face` ở đâu. Khung frame ở docs/03 mục 6.1 (và khung do `screen create` sinh ra) chỉ link tokens, base, components, screen.css, trong khi `studio doctor` coi `system/fonts.css` là nơi khai @font-face. Pilot khai trong components.css. | docs/03 mục 6.1, 6.4; `packages/cli/src/doctor.ts` | Gợi ý | Chốt một nơi (components.css hoặc fonts.css được link sẵn) và ghi vào docs/03. | Chỉ ghi |
| P12 | Hợp đồng chưa có ví dụ cho trang Design System: đường dẫn CSS từ `system/pages/` (`../tokens.css`) và dạng `data-node` (`DS-colors.xxx`, NodeId chấp nhận nhưng docs/03 mục 2 chỉ nêu `<mã màn>.<tên>`). | docs/03 mục 1, 2 | Gợi ý | Thêm khung mẫu cho page DS vào docs/03. | Chỉ ghi |
| P13 | C-A11Y-02 coi mọi `data-role="Chip…"` là control, kể cả nhãn chỉ để hiện thông tin. Pilot đổi các nhãn này sang `data-role="Tag"`. | docs/05 mục 1.2; `CONTROL_ROLE` trong `packages/checks/src/rules/probes.ts` | Gợi ý | Ghi rõ trong docs/05 rằng nhãn thông tin dùng role Tag. | Chỉ ghi |
| P14 | Phiên agent chạy headless không đọc được ảnh chụp và không ghi được file ngoài repo bằng công cụ Read/Write (bị từ chối vì nằm ngoài thư mục làm việc). File project được ghi bằng lệnh shell trong allowlist. Cách vòng qua: `studio snap --out <thư mục tạm trong worktree>`, xem ảnh, rồi xoá thư mục. | `studio snap` (mặc định ghi vào `<project>/.studio/snap/`) | Gợi ý (môi trường) | Cấp quyền đọc `~/DesignStudio` cho agent thiết kế, hoặc ghi rõ trong skill cách dùng `snap --out`. | Đã vòng qua bằng `--out`, chỉ ghi |
| P15 | Deep link `?frame=DS-colors` không mở page Design system: canvas luôn mở page Màn, frame DS không có trong DOM. Phải chọn page bằng ô chọn trên topbar hoặc panel Page. | `apps/web/src/canvas/CanvasPage.tsx` (`pageId` khởi tạo `'design'`, không đọc `link.frame`); docs/04 deep link | Nên sửa | Lúc mở trang, nếu `link.frame` thuộc page system thì khởi tạo `pageId` là `'system'`. | Đã xác nhận bằng Playwright, chỉ ghi |

## Sửa chỗ Chặn (AC13)

| Chỗ | File đã sửa | Test hồi quy (Vitest) | Đỏ trên mã cũ | Xanh sau khi sửa |
|---|---|---|---|---|
| P5 | `packages/checks/src/rules/probes.ts` (`tapProbes` trả thêm `clip`), `packages/checks/src/geometry.ts` (`intersection`), `packages/checks/src/rules/layout.ts` (C-LAYOUT-03 so phần nhìn thấy) | Mẫu `packages/checks/fixtures/C-LAYOUT-03/pass-scroll-clipped`, chạy qua `packages/checks/src/samples.test.ts` ("C-LAYOUT-03 › mẫu pass-scroll-clipped") | Có: 1 finding C-LAYOUT-03 | Có |
| P6 | `packages/checks/src/rules/probes.ts` (`textProbes`, `controlProbes` trả thêm `clip`), `packages/checks/src/pixels.ts` (`colorsIn`, `ringColors` nhận `clip`), `packages/checks/src/rules/a11y.ts` (C-A11Y-01, C-A11Y-02 lấy mẫu trong `clip`) | Mẫu `packages/checks/fixtures/C-A11Y-01/pass-scroll-clipped` và `packages/checks/fixtures/C-A11Y-02/pass-scroll-clipped`, chạy qua `samples.test.ts` | Có: mỗi mẫu 1 finding, ratio 1 | Có |

Cách xác nhận: chạy `npx vitest run packages/checks/src/samples.test.ts -t "C-LAYOUT-03"` (và `-t "C-A11Y-0[12]"`) trước khi sửa thì đỏ, sau khi sửa thì xanh. Các mẫu `fail*` cũ của ba luật vẫn bắt được lỗi. Sau khi sửa: `npx vitest run packages/checks` 199/199 xanh; toàn repo 952/952 xanh; `npm run lint` sạch.

Giới hạn còn lại của bản sửa: control khuất hẳn ngoài vùng cuộn thì không đo được viền trên ảnh chụp ở tư thế cuộn mặc định.

Bước vòng tự soi tới in-review, kiểm schema và kiểm canvas (vòng 5, 6) không gặp chỗ Chặn mới, nên không sửa thêm mã. Chỉ có P15 (Nên sửa).

## Lệch so với research r5

Không lệch. fixtures dùng đúng khuyến nghị: `licenseClass` "B", `theoryTotal` 600 (60 câu điểm liệt), đề 30 câu, 1 câu điểm liệt, 20 phút, đạt 27. decisions.md có dòng hết hạn 01/03/2027 (đổi sang 50/33/45). Copy và glossary không coi mô phỏng là một phần thi, không dùng "B2". Theo research, 20 phút và 27/30 mới có nguồn thứ cấp, và decisions.md ghi rõ điều này.

## Hợp đồng (AC14)

Không đổi hợp đồng: không sửa schema trong `packages/contract`, không đổi `schemaVersion`.

## Kiểm lại

Tester kiểm độc lập ngày 30/10/2026, trên cùng worktree và cùng project `~/DesignStudio/workspaces/starnest/projects/hoc-lai-o-to`. Không sửa file nào của project pilot.

1. **Check (AC8).** `npm run prepare:dist` thoát 0.
   - `studio check starnest/hoc-lai-o-to --json` thoát 0, `counts` = `{"block":0,"should":2,"hint":2}`, không có khoá `errors`. Có 4 finding: C-LAYOUT-06 S03, C-LAYOUT-05 S07, C-TOK-04 DS-typography, C-LAYOUT-06 DS-components, đều ở theme sáng.
   - `--frame <mã> --theme light|dark --json` chạy cho 14 tổ hợp (7 frame × 2 theme): tất cả thoát 0, block 0, không có `errors`. Counts từng ô trùng với bảng vòng 6 ở trên.
   - Miễn trừ: `waivers` của S03 và S07 đều `[]`, decisions.md không có miễn trừ nào. Khớp với số 0 ghi ở trên.
2. **screen.json (AC5, AC9).** S03 "Trang chủ": `status` "in-review", có 1 state (`mat-mang`). S07 "Làm bài thi": `status` "in-review", có 1 state (`het-gio`). Không chạy lại `studio status` vì màn đã ở in-review.
   - HTML của 4 frame màn: mọi `button` và `a` chỉ có icon đều có `aria-label`. Có `data-node`, `data-role` và `data-nav` (S03 ↔ S07). Không có `<script>`, không có URL `http(s)://`.
3. **Schema, dữ liệu và decisions (AC6, AC7, AC10).**
   - Chạy lại `node /tmp/pilot-validate.mjs <repo> <project>`: thoát 0, 11 file OK, bỏ qua flows và SOURCES vì không có. Script trong `/tmp` khác bản chép ở trên chỉ một dòng trắng. Chạy chính bản chép trong ghi chú này cũng thoát 0. `find` không thấy file JSON nào của project nằm ngoài danh sách đã kiểm (trừ `.studio/`). Không chạy lại server nên không kiểm lại `project.error`.
   - `data/fixtures.json`: `licenseClass` "B", `theoryTotal` 600, `questions` 30, `minutes` 20, `passScore` 27, `criticalQuestions` 1, `timeLeft` "14:32" (< 20 phút). Đúng theo AC6.
   - `data/glossary.json` có cặp "giấy phép lái xe hạng B" (tránh "B2", "bằng B2", "hạng B2") và "câu điểm liệt".
   - `grep -rn "B2\|thi mô phỏng" --include='*.html'` trên project: rỗng (thoát 1). HTML cũng không có chữ "mô phỏng".
   - Số quy định trên màn đều nằm trong `data-fixture`. Sau khi bỏ các `span[data-fixture]`, chữ số còn lại chỉ là: ngày thi "12/12/2026" (S03), số thứ tự câu "Câu 12/", "Câu 24/", "đã trả lời 24/", "Đề thi thử số 3", "00:00", và số thứ tự đáp án 1–3 (S07). Không có số nào là quy định nghiệp vụ.
   - decisions.md có đủ 3 nguồn (TT 108/2026/TT-BCA Điều 41, TT 12/2025/TT-BCA Phụ lục IV, Công văn 2262/CSGT-P5) và ghi chú rằng 20 phút và 27/30 mới có nguồn thứ cấp. Có nguyên dòng "Hết hạn 01/03/2027, khi đó đổi sang 50/33/45 và xem lại theoryTotal, criticalQuestions." Nhật ký có 6 vòng, mỗi vòng có số thứ tự, lệnh, counts và việc đã sửa. Vòng 5 không có bảng riêng mà ghi "như vòng 4".
4. **Test hồi quy đỏ trên mã cũ (AC13).** Sao lưu 5 file đã sửa (`geometry.ts`, `pixels.ts`, `rules/a11y.ts`, `rules/layout.ts`, `rules/probes.ts` trong `packages/checks/src`) ra `/tmp`, rồi ghi đè bằng `git show HEAD:<path>` (sau đó `git diff packages/checks/src` rỗng).
   - Chạy `npx vitest run packages/checks/src/samples.test.ts -t "C-LAYOUT-03|C-A11Y-01|C-A11Y-02"`: **3 đỏ**, đúng 3 mẫu `pass-scroll-clipped`. Mỗi mẫu có 1 finding của luật tương ứng (C-A11Y-01, C-A11Y-02, C-LAYOUT-03). 14 test còn lại xanh.
   - Chép lại bản sao lưu (diff trở lại 87+/17-), chạy lại: 17/17 xanh, các mẫu `fail` cũ vẫn bắt được lỗi.
   - Test đã đúng nên không phải viết lại. Không dùng `git stash`, không commit. Đã xoá bản sao lưu.
5. **Lint, test và độ sạch repo (AC15).**
   - `npm run lint` thoát 0. `npm run typecheck` thoát 0. `npm test` thoát 0 với 83 file và 952/952 test. Chạy riêng `npx vitest run atomic-write-kill`: 2/2 xanh.
   - `git status --porcelain` chỉ có 5 file mã đã sửa trong `packages/checks/src`, 3 thư mục mẫu `packages/checks/fixtures/*/pass-scroll-clipped/` và `docs/pilot-notes.md`. Không đổi hợp đồng nên không có thay đổi nào trong `packages/contract/schemas`, docs/03 hay `fixtures/sample-project`.
   - Không có file ảnh hay `.mjs` nào chưa được theo dõi. File bị ignore chỉ là `dist/` và `.tsbuild/`. Ba mẫu mới là trang S01 chung, không chứa nội dung pilot (không có S03, S07, "Biển báo" hay tên người dùng). Ảnh chụp và script pilot nằm ngoài repo, ở `~/DesignStudio/pilot-shots/` và `/tmp/pilot-*.mjs`.

Chỗ lệch tìm thấy, không có lỗi thật:
- Ngày thi "12/12/2026" ở S03 và S03@mat-mang được gõ thẳng, dù fixtures có `user.examDate`. Đây không phải số quy định nên không vi phạm AC6. Gợi ý: dùng `data-fixture="user.examDate"` để dữ liệu chỉ nằm một chỗ.
- glossary dùng "học mô phỏng" làm từ nên dùng. Điều này khớp với D2 trong decisions.md và không coi mô phỏng là phần thi, nên không lệch AC6.

# Pilot M4: review, kiểm xuyên màn, Prototype (hoc-lai-o-to)

Ngày chạy: 31/10/2026. Nhánh: `program/design-studio-1aib`, code M4 chưa commit.

Kết quả: chạy được trọn vòng review và kiểm xuyên màn trên dữ liệu thật của pilot, cả khi server tắt (CLI cục bộ) lẫn khi server bật (CLI qua REST). Page Review, panel Review, trang tổng quan vòng và Prototype hiện đúng dữ liệu. **Chưa chạy trên điện thoại thật** (xem checklist cuối mục).

## Môi trường

- Chép `~/DesignStudio` sang `/tmp/srvtry/home` bằng `cp -R`, mọi lệnh chạy với `STUDIO_HOME=/tmp/srvtry/home`. Trước khi chép đã kiểm `~/DesignStudio` không có `server.json` (không có server thật đang chạy, nên CLI trên bản chép không thể gọi nhầm sang server thật). Sau pilot, `~/DesignStudio/workspaces/starnest/projects/hoc-lai-o-to` vẫn không có thư mục `reviews/`.
- CLI: `node packages/cli/dist/bin.js …` (gọi tắt `studio`), sau `npx tsc -b` và `npm run build -w @studio/frame-runtime`.
- Server cho phần giao diện: `startServer({ port: 4517, framePort: 4518, lan: { port: 4519, framePort: 4520 } })` từ `apps/server/dist/main.js`, chạy bằng `node --input-type=module -e …` (không dùng `e2e/support/serve.mjs` vì script đó xoá `STUDIO_HOME`). Web: `STUDIO_API_PORT=4517 STUDIO_WEB_PORT=5299 VITE_FRAME_PORT=4518 npm run dev -w @studio/web`. Cổng riêng để không đụng server thật hay bộ e2e.
- Log lệnh: `/tmp/srvtry/logs/pilot-cli.log` (mọi lệnh, đầu ra JSON và mã thoát), `pilot-server.log`, `pilot-web.log`, `pilot-shots.log`. Ảnh chụp: `/tmp/srvtry/shots/`. Đều nằm ngoài repo, mất khi máy xoá `/tmp`.

## Lệnh và kết quả

| Lệnh | Chế độ | Mã thoát | Kết quả |
|---|---|---|---|
| `studio review start starnest/hoc-lai-o-to --frames S03,S07 --json` | cục bộ | 0 | Tạo `reviews/round-01/round.json`, `status: open`, `rules: []`, `closed: []`. S03 và S07 đã ở `in-review` từ pilot M3 nên không phải đổi trạng thái |
| `studio review snapshot starnest/hoc-lai-o-to --json` | cục bộ | 0 | 4 ảnh (S03 `e0c9897dbe31`, S07 `3a6e4fc80d33` × sáng, tối), `source: cache` (lấy từ `.studio`, không phải vẽ lại), `errors: []` |
| `studio review submit … --frame S07 --file /tmp/srvtry/review-S07.json --json` | cục bộ | 0 | File mẫu ghi verdict `PASS` nhưng `specUx` = 3 và một mục Nên sửa còn mở: core ghi `REVISE`, `verdictAdjusted: true` |
| `studio review submit … --frame S03 --file /tmp/srvtry/review-S07.json --json` | cục bộ | 4 | `REVIEW_INVALID`, `issues: [{ path: "frame", … }]`; không ghi file (ca lỗi cố ý) |
| `studio check starnest/hoc-lai-o-to --project-wide --json` | cục bộ | 0 | 1 finding C-XF-02 (Nên sửa), `counts {block 0, should 1, hint 0}`. Xem P17, P18 |
| `studio check … --project-wide --json` | server | 0 | Như chạy cục bộ |
| `studio review snapshot … --json` | server | 0 | Như chạy cục bộ |
| `studio review start … --frames S03,S07,S07@het-gio,DS-colors --json` | server | 4 | `REVIEW_NOT_READY`: "DS-colors (không thuộc màn nào)"; không ghi file, vòng 1 vẫn mở (ca lỗi cố ý) |

File review mẫu (`reviewer: "pilot-mau"`, ghi chú "File mẫu cho pilot M4, không phải review thật") chỉ để chạy thử lệnh, không phải đánh giá thiết kế thật. `GET /api/projects/starnest/hoc-lai-o-to/reviews` sau đó trả vòng 1 `open`, S03 `review: null`, S07 `REVISE` với 1 mục Nên sửa `open`, mỗi frame có một bộ ảnh chốt hai theme.

## Giao diện (Playwright Chromium 1440 × 900, script inline, log ở `pilot-shots.log`)

- Canvas mở được, không có lỗi console hay `pageerror`.
- Page "Review v1": lưới S03 (Chưa chấm) và S07 (thẻ 8 ô, ô ĐT có cảnh báo 3, REVISE, "Còn mở: 0 / 1 / 0"). Bấm S07: tab Review hiện phiên bản `3a6e4fc80d33`, bảng 8 điểm, "Ngưỡng đạt: 4", reviewer `pilot-mau`, ghi chú, mục F1 `S07.timer` "Mở". Đúng với file vừa nộp.
- "Tổng quan vòng": PASS 0, REVISE 1, Chưa chấm 1, mục sửa còn mở 1 (Nên sửa 1); thanh "Đúng đặc tả" 3,0 có cảnh báo, các tiêu chí khác 4,0; "Vòng này chưa chốt quy tắc chung"; Kiểm xuyên màn C-XF-02 có 1 lỗi kèm `S03.examMinutes` và ba frame; Màn REVISE: "S07 · Làm bài thi, thấp nhất 3 ở Đúng đặc tả, còn mở 1".
- Prototype: mở `?frame=S03`, nhấn `P`: lớp phủ khung thiết bị 83%. Chạm `data-nav` đầu tiên của S03 (`S07`) thì sang "S07 · Làm bài thi"; canvas phía sau không còn viền chọn.
- Ảnh đã xem bằng cách chép tạm vào worktree rồi xoá (P20).

## Chỗ vướng (M4)

| Mã | Mô tả | Lệnh hoặc mục | Mức độ | Đề xuất | Trạng thái |
|---|---|---|---|---|---|
| P16 | `review start --frames S03,S07` chỉ đưa đúng hai frame index vào vòng; state `S03@mat-mang`, `S07@het-gio` không tự vào, nên `snapshot` cũng không chốt ảnh của state. Muốn review state phải liệt kê từng frame. | `studio review start`; docs/04 mục 6 | Nên sửa | Thêm `--screens S03,S07` (mở rộng ra mọi state) hoặc ghi rõ trong skill rằng phải liệt kê state. | Chỉ ghi |
| P17 | C-XF-02 so theo `data-role` nên Tag biến thể nhấn (`c-chip--accent`, `S03.examMinutes`, nền xanh) bị báo lệch màu với Tag thường (`S03.streak`, `S07.topic`). Đúng câu chữ docs/05 mục 1.8, nhưng hợp đồng chưa có cách khai biến thể có chủ ý. | `studio check --project-wide`; docs/03 mục 2, docs/05 mục 1.8 | Nên sửa (hợp đồng) | Cho `data-role` có hậu tố biến thể (`Tag/accent`) hoặc thêm `data-variant`, và C-XF-02 so theo cặp (role, biến thể). | Chỉ ghi |
| P18 | Thông báo C-XF-02 khó đọc: "màu nền A ở S03, S03@mat-mang, khác B ở S03, S03@mat-mang, S07". S03 nằm ở cả hai nhóm vì gom theo frame chứ không theo node. | `packages/checks/src/rules/xf.ts` | Gợi ý | Ghi node của từng nhóm (`S03.examMinutes` và `S03.streak`, `S07.topic`). | Chỉ ghi |
| P19 | Frame Design System bị từ chối với `REVIEW_NOT_READY` ("không thuộc màn nào"), cùng mã với màn chưa `in-review`. Agent đọc mã sẽ tưởng phải đổi trạng thái. | `studio review start` | Gợi ý | Mã riêng (ví dụ `FRAME_NOT_REVIEWABLE`) hoặc ghi vào docs/04 mục 6. | Chỉ ghi |
| P20 | Phiên agent headless vẫn không đọc được ảnh ngoài thư mục làm việc (giống P14), và công cụ Write không ghi được vào `/tmp`. | Chụp màn pilot | Gợi ý (môi trường) | Như P14. Lần này chép ảnh vào một thư mục tạm trong worktree, xem, rồi xoá; file review mẫu ghi bằng `node -e`. | Đã vòng qua |
| P21 | Ở 1440 px, thanh trên cắt chữ: breadcrumb "Học lái ô", ô chọn page "Review v" và "Tổng qu". | Canvas, page Review | Gợi ý | Rút breadcrumb trước khi cắt ô chọn page, hoặc cho ô chọn page rộng theo nội dung. | Chỉ ghi |

Không gặp chỗ Chặn nào, nên không sửa mã vì pilot.

## Checklist thử trên điện thoại thật (CHƯA CHẠY TRÊN MÁY THẬT)

Mọi mục dưới đây **chưa chạy trên máy thật**. E2E chỉ giả lập điện thoại bằng Chromium và WebKit của Playwright (390 × 844 và 412 × 915, `isMobile`, `hasTouch`) trên IP LAN của chính Mac này. Cách làm của bản hiện tại (sau vòng sửa review 1): token chỉ nằm trong query ở lần mở đầu (`/m/<ws>/<p>?t=`), server đổi sang cookie phiên `HttpOnly; SameSite=Lax; Path=/` rồi 303 bỏ `t`; mọi request sau (cả iframe cổng frame và WS) dùng cookie; WS LAN `/api/lan/events` đẩy `frame.changed` và `lan.closed`.

Chuẩn bị: Mac và điện thoại cùng một Wi-Fi (không dùng mạng khách có cách ly client), server Studio chạy bằng `npm run dev:server`, mở project trên canvas, bấm Chia sẻ → Bật xem qua LAN, ghi lại IP trong link.

1. **Firewall macOS.** Cài đặt hệ thống → Mạng → Tường lửa đang bật: lần bật LAN đầu tiên, macOS có hỏi "Cho phép kết nối đến" cho `node` không. Thử cả hai: Cho phép (điện thoại mở được) và Từ chối (điện thoại báo không kết nối, Studio phải vẫn chạy bình thường trên 127.0.0.1). Ghi lại khi "Chặn mọi kết nối đến" đang bật thì có cách nào ngoài tắt tường lửa.
2. **Safari iOS, quét QR.** Mở bằng Camera → link mở trong Safari, hiện S01 (hoặc `start` của luồng đầu). Chạm `data-nav` chuyển màn, ← lùi, nút về màn đầu, đổi theme app Sáng/Tối. Ghi phiên bản iOS.
3. **Cookie trên Safari iOS và Chrome Android.** Mở link: thanh địa chỉ phải còn `/m/<ws>/<p>` không có `?t=`, lịch sử trình duyệt không lưu token. Cookie của cổng 4317 phải tới iframe cổng 4318 (frame hiện được) trên Safari iOS (ITP) và Chrome Android. Thử thêm Safari chế độ Riêng tư và khi "Chặn mọi cookie" bật: ghi lại trang báo gì (dự kiến: "Link không hợp lệ", vì không giữ được cookie).
4. **ws:// và khoá màn hình.** Mở prototype, khoá máy 1 phút, mở lại: trang phải vẫn ở màn đang xem, WS tự nối lại (sửa một file trên Mac thì điện thoại tự cập nhật). Tắt LAN trên Mac khi điện thoại đang mở: trang chuyển ngay sang "Link xem qua LAN đã hết hạn" (`lan.closed`). Tắt khi điện thoại đang khoá, mở lại: trang chuyển sang hết hạn khi hiện lại (`visibilitychange`).
5. **Chrome Android, mở link dán tay.** Như mục 2, thêm nút Back của hệ thống: ghi lại nó lùi màn hay rời trang (shell điện thoại hiện không ghi lịch sử màn vào `history`).
6. **Hết hạn và token sai.** Bật lại LAN trên Mac (cấp token mới): link cũ trên điện thoại ra "hết hạn". Sửa một ký tự của token: ra "Link không hợp lệ" và mã `LAN_TOKEN_INVALID`.
7. **Sửa file khi điện thoại đang xem.** Sửa `screens/<màn đang xem>/index.html`: điện thoại tự nạp lại frame trong khoảng 1–2 s và vẫn ở màn đó, nút Lùi giữ lịch sử.
8. **Mạng có VPN hoặc Docker/OrbStack.** Bật VPN trên Mac rồi bật LAN: link phải dùng IP Wi-Fi (`en0`), không dùng IP `utun` hay `bridge`.
