import type { ReviewFix, ReviewVerdict } from '@studio/contract';
import type { FrameInfo } from '../canvas/frame-info.js';
import { vi } from '../i18n/vi.js';
import { CopyButton } from '../pages/CopyButton.js';
import { Icon } from '../shell/Icon.js';
import { SEVERITIES, type SeverityCounts } from './summary.js';

export const SEVERITY_ICON = { blocker: 'octagon', should: 'warn', polish: 'info' } as const;
export const FIX_STATUS_ICON = { open: 'dot', fixed: 'check', verified: 'ok' } as const;

/** Tên màn trong vòng review: `S07 · Làm bài thi`, frame trạng thái kèm mã màn gốc (`S07 · Hết giờ`); frame không còn thì mã frame. */
export const frameName = (id: string, info: FrameInfo | undefined): string =>
  !info ? id : info.kind === 'screen' ? `${info.code} · ${info.title}` : info.kind === 'state' ? `${info.parent} · ${info.title}` : info.title;

/** Verdict bằng chữ kèm icon (không chỉ dựa vào màu). */
export function VerdictChip({ verdict }: { verdict: ReviewVerdict }) {
  return (
    <span className={`verdict verdict--${verdict.toLowerCase()}`}>
      <Icon name={verdict === 'PASS' ? 'ok' : 'rotate'} />
      {vi.review.verdict[verdict]}
    </span>
  );
}

/** Icon verdict nhỏ ở cây layer. */
export function VerdictMark({ verdict }: { verdict: ReviewVerdict }) {
  return (
    <span className={`vi-mark vi-mark--${verdict.toLowerCase()}`} role="img" aria-label={vi.review.verdict[verdict]}>
      <Icon name={verdict === 'PASS' ? 'ok' : 'rotate'} />
    </span>
  );
}

/** Số mục theo mức (Chặn, Nên sửa, Gợi ý); `withLabel` hiện tên mức cạnh số. */
export function SevCounts({ counts, withLabel }: { counts: SeverityCounts; withLabel?: boolean }) {
  return (
    <span className="sevcounts">
      {SEVERITIES.map((severity: ReviewFix['severity']) => (
        <span key={severity} className={`sevcount sev sev--${severity}`} aria-label={vi.review.sevCount(vi.review.severity[severity], counts[severity])} title={vi.review.severity[severity]}>
          <Icon name={SEVERITY_ICON[severity]} />
          {withLabel ? vi.review.sevCount(vi.review.severity[severity], counts[severity]) : counts[severity]}
        </span>
      ))}
    </span>
  );
}

/** Icon "dưới ngưỡng 4" đi cùng điểm thấp. */
export const LowMark = () => (
  <span role="img" aria-label={vi.review.belowThreshold} className="low-mark">
    <Icon name="warn" size={12} />
  </span>
);

/** Câu lệnh CLI chỉ xuống dòng ở khoảng trắng (mỗi từ một span nowrap), kèm nút Chép. */
export function CommandLine({ text }: { text: string }) {
  const words = text.split(' ');
  return (
    <div className="command">
      <code className="command__text">
        {words.map((word, index) => (
          <span key={index}>
            <span className="command__tok">{word}</span>
            {index < words.length - 1 && ' '}
          </span>
        ))}
      </code>
      <CopyButton text={text} label={vi.review.copy} doneLabel={vi.review.copied} withText />
    </div>
  );
}
