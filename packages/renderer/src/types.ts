import type { FrameChecks, RenderErrorRecord } from '@studio/contract';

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
}

export interface RenderOutput {
  /** Ảnh PNG 2× (docs/04 mục 5.2). */
  png: Uint8Array;
  checks: FrameChecks;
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
