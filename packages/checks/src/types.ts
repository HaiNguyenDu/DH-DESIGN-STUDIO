import type { CheckFinding, Fixtures, Flows, FrameFacts, Glossary, Project, ProjectFinding, Screen, Sources, TokensContrast } from '@studio/contract';
import type { Page } from 'playwright';
import type { DeviceSpec } from './devices.js';

export type ThemeName = CheckFinding['theme'];

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Đầu vào của `runChecks`: một frame ở một (phiên bản, theme). */
export interface RunChecksInput {
  frame: string;
  version: string;
  theme: ThemeName;
  device: string;
  projectDir: string;
  /** Chỉ chạy luật phụ thuộc màu. Bỏ trống thì theo theme: theme đầu chạy đủ luật, theme sau chỉ luật màu. */
  colorOnly?: boolean;
}

/** Chữ nhìn thấy trong frame, mỗi phần tử một dòng (không gồm chữ của `.icon`, script, style). */
export interface TextEntry {
  /** Chữ đã gộp khoảng trắng và cắt hai đầu. */
  text: string;
  /** `data-node` hợp lệ gần nhất (chính phần tử hoặc tổ tiên). */
  node?: string;
  /** Hộp của phần tử mang `data-node` gần nhất, không có thì của phần tử chứa chữ. */
  rect: Rect;
}

export type Loaded<T> = { status: 'ok'; value: T } | { status: 'missing' } | { status: 'invalid'; message: string };

export interface FrameEntry {
  /** `S07`, `S07@het-gio` hoặc `DS-colors`. */
  id: string;
  /** Đường dẫn tuyệt đối của file HTML. */
  file: string;
}

/** Token đã resolve cho một theme: biến chung ở `:root` cộng biến riêng của theme, giá trị đã là giá trị cuối. */
export interface TokenSet {
  theme: ThemeName;
  /** Tên biến (`--color-text-primary`) → giá trị CSS như viết trong `tokens.css`. */
  vars: ReadonlyMap<string, string>;
}

export interface CheckContext extends RunChecksInput {
  /** `project.themes`; không đọc được `project.json` thì chỉ có theme đang chạy. */
  themes: readonly ThemeName[];
  /** Theme đang chạy là theme đầu của project: chỉ khi đó luật không phụ thuộc màu mới chạy. */
  isFirstTheme: boolean;
  deviceSpec: DeviceSpec;
  project: Project | undefined;
  tokens: TokenSet;
  fixtures: Fixtures | undefined;
  glossary: Glossary | undefined;
  sources: Sources | undefined;
  contrast: TokensContrast | undefined;
  /** `screen.json` của màn chứa frame (không có với frame Design System). */
  screen: Loaded<Screen>;
  /** Đường dẫn tuyệt đối file HTML nguồn của frame. */
  frameFile: string | undefined;
  /** Hộp của cả frame (gốc 0,0, cỡ thiết bị), dùng cho vi phạm không gắn phần tử. */
  frameRect: Rect;
  /** Mọi frame của project, theo `screen.json` và `system.json` hợp lệ. */
  frames(): Promise<FrameEntry[]>;
  /** Nội dung file HTML nguồn (không phải DOM đã render). Rỗng nếu không tìm thấy file. */
  source(): Promise<string>;
  texts(): Promise<TextEntry[]>;
  /** Tính một lần cho mỗi lượt chạy rồi giữ lại. */
  memo<T>(key: string, compute: () => Promise<T>): Promise<T>;
}

/** Vi phạm do luật trả về. `runChecks` điền `rule`, `severity`, `theme`. */
export type RawFinding = Omit<CheckFinding, 'rule' | 'severity' | 'theme' | 'rect' | 'measured' | 'expected' | 'fix'> &
  Required<Pick<CheckFinding, 'rect' | 'measured' | 'expected' | 'fix'>>;

/** Một luật kiểm (docs/05 mục 1): chạy trên DOM đã render, trả về các vi phạm. */
export interface CheckRule {
  id: string;
  severity: CheckFinding['severity'];
  /** Kết quả đổi theo theme: chạy ở mọi theme. Luật còn lại chỉ chạy ở theme đầu của project. */
  colorDependent: boolean;
  run(page: Page, ctx: CheckContext): Promise<RawFinding[]>;
}

/** Ngữ cảnh của luật xuyên màn: số đo của mọi frame màn hình ở theme đầu, theo thứ tự frame của project. */
export interface ProjectCheckContext {
  /** Mã mọi frame màn hình (`S07`, `S07@het-gio`), kể cả frame không lấy được số đo. */
  frames: readonly string[];
  facts: readonly FrameFacts[];
  /** `flows/flows.json`; thiếu hoặc không hợp lệ thì `undefined`. */
  flows: Flows | undefined;
}

/** Vi phạm do luật xuyên màn trả về. `runProjectWideChecks` điền `rule`, `severity`. */
export type RawProjectFinding = Omit<ProjectFinding, 'rule' | 'severity'>;

/** Luật xuyên màn (docs/05 mục 1.8): so số đo giữa các frame, không cần page. */
export interface ProjectRule {
  id: string;
  severity: ProjectFinding['severity'];
  run(ctx: ProjectCheckContext): RawProjectFinding[];
}
