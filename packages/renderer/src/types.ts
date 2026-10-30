import type { FrameChecks, FrameFacts, FrameNodes, RenderErrorRecord, SnapshotLevelName } from '@studio/contract';

export interface RenderRequest {
  frame: string;
  version: string;
  theme: 'light' | 'dark';
  /** Thư mục gốc của project. Frame chỉ được đọc file nằm trong đây. */
  projectDir: string;
  /** Đường dẫn tuyệt đối của file HTML của frame. */
  file: string;
  device: string;
  width: number;
  height: number;
  /** Chỉ chạy luật phụ thuộc màu. Bỏ trống thì theo theme: theme đầu chạy đủ luật, theme sau chỉ luật màu. */
  colorOnly?: boolean;
  /** Xuất thêm PNG 1x (cho `studio snap`) vào `RenderOutput.png1x`. */
  png1x?: boolean;
  /** Đo số liệu cho luật xuyên màn (`collectFrameFacts`) vào `RenderOutput.facts`. Core đặt ở theme đầu của project. */
  facts?: boolean;
}

export interface RenderOutput {
  /** Ảnh theo mức (docs/04 mục 5.2): 2x là PNG, 1x và 0.25x là WebP. */
  images: Record<SnapshotLevelName, Uint8Array>;
  /** Có khi request đặt `png1x`. */
  png1x?: Uint8Array;
  checks: FrameChecks;
  /** Bản đồ node (AC20). Core coi kết quả là đủ chỉ khi có cả ảnh, checks và nodes. */
  nodes: FrameNodes;
  /** Có khi request đặt `facts`. */
  facts?: FrameFacts;
}

export type RenderErrorCode = RenderErrorRecord['code'];

/** Lỗi của riêng một frame. `file` tính từ thư mục project. */
export class RenderError extends Error {
  readonly code: RenderErrorCode;
  readonly file: string;

  constructor(code: RenderErrorCode, file: string, message: string) {
    super(message);
    this.name = 'RenderError';
    this.code = code;
    this.file = file;
  }
}

export interface FrameRenderer {
  /** Số việc chạy song song tối đa. Người gọi (hàng đợi ưu tiên của core) không đưa nhiều hơn số này. */
  readonly concurrency: number;
  start(): Promise<void>;
  /** Chụp và kiểm một frame. Lỗi của frame ném `RenderError`; pool vẫn dùng tiếp được. */
  render(request: RenderRequest): Promise<RenderOutput>;
  close(): Promise<void>;
}
