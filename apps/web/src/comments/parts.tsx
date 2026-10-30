import type { Comment } from '@studio/contract';
import { relativeTime } from '../api/relative-time.js';
import { vi } from '../i18n/vi.js';
import { Icon } from '../shell/Icon.js';
import type { IconName } from '../shell/icon-paths.js';
import { formatFull } from './time.js';

type Status = Comment['status'];

export const STATUS_LABEL: Record<Status, string> = {
  open: vi.comments.statusOpen,
  fixed: vi.comments.statusFixed,
  closed: vi.comments.statusClosed,
  wontfix: vi.comments.statusWontfix,
};

const STATUS_ICON: Record<Status, IconName> = { open: 'dot', fixed: 'check', closed: 'ok', wontfix: 'ban' };

/** Chip trạng thái: luôn có icon và chữ, không chỉ dựa vào màu. */
export function StatusChip({ status }: { status: Status }) {
  return (
    <span className={`status status--${status}`}>
      <Icon name={STATUS_ICON[status]} size={12} />
      {STATUS_LABEL[status]}
    </span>
  );
}

export function AgentBadge() {
  return <span className="badge-agent">{vi.comments.agent}</span>;
}

/** Số thứ tự trong ghim; Đã sửa và Không sửa có thêm dấu nhỏ ở góc. */
export function PinNumber({ number, status }: { number: number; status: Status }) {
  return (
    <>
      {number}
      {(status === 'fixed' || status === 'wontfix') && (
        <span className={`pin__mark pin__mark--${status}`}>
          <Icon name={status === 'fixed' ? 'check' : 'ban'} size={12} />
        </span>
      )}
    </>
  );
}

/** Thời gian tương đối; tooltip hiện thời gian đầy đủ khi rê chuột vào. */
export function TimeStamp({ iso, className }: { iso: string; className: string }) {
  return (
    <time className={`${className} has-tip`} dateTime={iso}>
      {relativeTime(iso)}
      <span className="tooltip tip-time" role="tooltip">{formatFull(iso)}</span>
    </time>
  );
}
