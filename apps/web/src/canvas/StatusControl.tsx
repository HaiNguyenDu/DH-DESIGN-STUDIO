import { useRef, useState } from 'react';
import type { ScreenStatus } from '@studio/contract';
import { blockedCounts, type BlockingItem } from '../checks/waiver-target.js';
import { vi } from '../i18n/vi.js';
import { Icon } from '../shell/Icon.js';
import type { IconName } from '../shell/icon-paths.js';
import { useDismiss } from '../shell/useDismiss.js';

export const STATUSES: readonly ScreenStatus[] = ['draft', 'in-review', 'changes-requested', 'approved'];

const CHIP: Record<ScreenStatus, { className: string; icon: IconName }> = {
  draft: { className: 'chip--draft', icon: 'dashed' },
  'in-review': { className: 'chip--review', icon: 'eye' },
  'changes-requested': { className: 'chip--fix', icon: 'warn' },
  approved: { className: 'chip--approved', icon: 'ok' },
};

const MARK: Record<ScreenStatus, { className: string; icon?: IconName }> = {
  draft: { className: 'fchip--draft' },
  'in-review': { className: 'fchip--review', icon: 'eye' },
  'changes-requested': { className: 'fchip--fix', icon: 'warn' },
  approved: { className: 'fchip--approved', icon: 'check' },
};

/** Chấm trạng thái của màn trên nhãn frame và ở cây layer; nháp là vòng nét đứt, không có icon. */
export function StatusMark({ status }: { status: ScreenStatus }) {
  const name = vi.status[status];
  const mark = MARK[status];
  return (
    <span className={`fchip ${mark.className}`} role="img" aria-label={name} title={name} data-testid="frame-status" data-status={status}>
      {mark.icon && <Icon name={mark.icon} />}
    </span>
  );
}

interface StatusControlProps {
  status: ScreenStatus;
  busy: boolean;
  onSelect: (status: ScreenStatus) => void;
}

/** Control Trạng thái của màn đang chọn: chip bấm mở menu bốn trạng thái. */
export function StatusControl({ status, busy, onSelect }: StatusControlProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useDismiss(ref, open, () => setOpen(false));
  const chip = CHIP[status];
  return (
    <span className="status-wrap" ref={ref} data-testid="status-control">
      <button
        type="button"
        className={`chip chip--button ${chip.className}`}
        data-status={status}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={vi.status.chipAria(vi.status[status])}
        aria-busy={busy}
        disabled={busy}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name={chip.icon} />
        {vi.status[status]}
        <Icon name="chev" size={12} />
      </button>
      {open && (
        <div className="menu" role="menu" aria-label={vi.status.menu}>
          {STATUSES.map((item) => (
            <button
              key={item}
              type="button"
              className="menu__item"
              role="menuitemradio"
              aria-checked={item === status}
              data-status={item}
              autoFocus={item === status}
              onClick={() => {
                setOpen(false);
                if (item !== status) onSelect(item);
              }}
            >
              <Icon name={CHIP[item].icon} />
              <span className="menu__label">{vi.status[item]}</span>
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

interface BlockedNoticeProps {
  blocking: readonly BlockingItem[];
  themes: readonly string[];
  /** Không còn lỗi Chặn nào miễn trừ được (chỉ còn frame không kiểm được) thì nút Miễn trừ tắt. */
  canWaive: boolean;
  onSee: () => void;
  onWaive: () => void;
}

/** Thông báo bị từ chối dưới control Trạng thái: số lỗi Chặn theo theme, "Xem lỗi Chặn" và "Miễn trừ". */
export function BlockedNotice({ blocking, themes, canWaive, onSee, onWaive }: BlockedNoticeProps) {
  const { total, byTheme } = blockedCounts(blocking, themes);
  const detail = byTheme.map((item) => vi.status.blockedDetail(item.count, vi.checks.themeName(item.theme))).join(', ');
  return (
    <div className="banner banner--error info-banner" role="alert" data-testid="status-blocked">
      <div className="banner__row">
        <Icon name="octagon" />
        <span className="banner__text">{vi.status.blocked(total, detail)}</span>
      </div>
      <div className="banner__actions">
        <button type="button" className="btn btn--secondary btn--sm" onClick={onSee}>{vi.status.seeBlocking}</button>
        <button type="button" className="btn btn--secondary btn--sm" disabled={!canWaive} onClick={onWaive}>{vi.status.waive}</button>
      </div>
    </div>
  );
}

/** Lỗi khác của việc đổi trạng thái (mất kết nối, bị từ chối vì lý do khác). */
export function StatusError({ message }: { message: string }) {
  return (
    <div className="banner banner--error info-banner" role="alert" data-testid="status-error">
      <div className="banner__row">
        <Icon name="alert" />
        <span className="banner__text">{message}</span>
      </div>
    </div>
  );
}
