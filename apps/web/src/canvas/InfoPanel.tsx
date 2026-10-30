import type { ReactNode } from 'react';
import type { FileError } from '@studio/contract';
import { vi } from '../i18n/vi.js';
import { Icon } from '../shell/Icon.js';
import type { FrameInfo } from './frame-info.js';

export type RightTab = 'inspect' | 'comment' | 'check' | 'info' | 'review';

const TABS: ReadonlyArray<{ id: RightTab; label: string }> = [
  { id: 'inspect', label: vi.canvas.inspectTab },
  { id: 'comment', label: vi.canvas.commentTab },
  { id: 'check', label: vi.canvas.checkTab },
  { id: 'info', label: vi.canvas.infoTab },
];
const REVIEW_TAB = { id: 'review', label: vi.review.tab } as const;

interface InfoPanelProps {
  tab: RightTab;
  onTab: (tab: RightTab) => void;
  /** Nội dung tab Inspect. */
  inspect: ReactNode;
  /** Nội dung tab Góp ý và số góp ý mở (hiện cạnh tên tab khi > 0). */
  comment: ReactNode;
  openComments: number;
  /** Nội dung tab Kiểm và số lỗi Chặn chưa miễn trừ (hiện cạnh tên tab khi > 0). */
  check: ReactNode;
  blocking: number;
  /** Nội dung tab Review; `null` thì không có tab. `reviewFirst` (page Review): tab Review thay chỗ Inspect. */
  review: ReactNode;
  reviewFirst: boolean;
  /** Control Trạng thái của màn đang chọn (không có khi không chọn màn) và thông báo dưới nó. */
  statusControl: ReactNode;
  statusNotice: ReactNode;
  frame: FrameInfo | null;
  sectionName: string | undefined;
  errors: readonly FileError[];
  hidden: boolean;
}

/** Panel phải 304: tab Inspect, Góp ý, Kiểm và Thông tin; thêm tab Review khi frame đang chọn có trong vòng review. */
export function InfoPanel(props: InfoPanelProps) {
  const { onTab, inspect, comment, openComments, check, blocking, review, reviewFirst, statusControl, statusNotice, frame, sectionName, errors, hidden } = props;
  const tabs = reviewFirst ? [REVIEW_TAB, ...TABS.slice(1)] : review === null ? TABS : [...TABS, REVIEW_TAB];
  // Tab đang chọn không có ở bộ tab hiện tại (ví dụ Inspect trên page Review) thì mở tab đầu tiên phù hợp.
  const tab = tabs.some((item) => item.id === props.tab) ? props.tab : reviewFirst ? 'review' : 'info';
  return (
    <aside className="panel panel--right" aria-label={vi.canvas.rightPanel} aria-hidden={hidden || undefined} inert={hidden || undefined}>
      <div className="tabs">
        <div className={`seg seg--boxed seg--thumb seg--fill seg--n${tabs.length}`} role="tablist" aria-label={vi.canvas.tabs} style={{ ['--n' as string]: tabs.length, ['--i' as string]: tabs.findIndex((item) => item.id === tab) }}>
          {tabs.map((item) => (
            <button key={item.id} className="seg__item" role="tab" aria-selected={item.id === tab} type="button" id={`tb-${item.id}`} aria-controls={`tp-${item.id}`} onClick={() => onTab(item.id)}>
              {item.label}
              {item.id === 'comment' && openComments > 0 && <span className="seg__count" aria-label={vi.comments.openCount(openComments)}>{openComments}</span>}
              {item.id === 'check' && blocking > 0 && <span className="seg__count" aria-label={vi.checks.tabCount(blocking)} data-testid="check-tab-count">{blocking}</span>}
              {item.id === 'info' && errors.length > 0 && <span className="warn-chip" aria-label={vi.canvas.schemaWarn}><Icon name="warn" size={12} /></span>}
            </button>
          ))}
          <span className="seg__thumb" aria-hidden="true" />
        </div>
      </div>
      <div className="panel__body">
        {tab === 'inspect' && <div className="tabpanel" role="tabpanel" id="tp-inspect" aria-labelledby="tb-inspect">{inspect}</div>}
        {tab === 'comment' && <div className="tabpanel" role="tabpanel" id="tp-comment" aria-labelledby="tb-comment">{comment}</div>}
        {tab === 'check' && <div className="tabpanel tabpanel--check" role="tabpanel" id="tp-check" aria-labelledby="tb-check">{check}</div>}
        {tab === 'review' && <div className="tabpanel" role="tabpanel" id="tp-review" aria-labelledby="tb-review">{review}</div>}
        <div className="tabpanel" role="tabpanel" id="tp-info" aria-labelledby="tb-info" hidden={tab !== 'info'}>
          {errors.length > 0 && (
            <div className="issue" role="alert">
              <div className="issue__head"><Icon name="alert" />{vi.canvas.schemaTitle}</div>
              {errors.map((error, index) => (
                <div key={index}>
                  <div className="issue__row"><span className="issue__key">{vi.canvas.schemaFile}</span><span className="mono">{error.file}</span></div>
                  {error.path && <div className="issue__row"><span className="issue__key">{vi.canvas.schemaField}</span><span className="mono">{error.path}</span></div>}
                  <div className="issue__row"><span className="issue__key">{vi.canvas.schemaMessage}</span><span className="mono">{error.message}</span></div>
                </div>
              ))}
              <div className="stale-note"><Icon name="info" />{vi.canvas.schemaStale}</div>
            </div>
          )}
          {frame ? (
            <>
              <div className="infohead"><h2 className="text-subhead">{frame.kind === 'screen' ? `${frame.code} · ${frame.title}` : frame.title}</h2></div>
              {statusControl && <dl className="info"><dt>{vi.status.label}</dt><dd>{statusControl}</dd></dl>}
              {statusNotice}
              <dl className="info">
                {sectionName && (<><dt>{vi.canvas.info.section}</dt><dd>{sectionName}</dd></>)}
                <dt>{vi.canvas.info.size}</dt>
                <dd className="mono">{frame.width} × {frame.height}</dd>
                <dt>{vi.canvas.info.device}</dt>
                <dd>{frame.device}</dd>
                <dt>{vi.canvas.info.file}</dt>
                <dd className="mono" style={{ overflowWrap: 'anywhere' }}>{frame.file}</dd>
                {frame.version && (<><dt>{vi.canvas.info.version}</dt><dd className="mono">{frame.version}</dd></>)}
              </dl>
            </>
          ) : (
            errors.length === 0 && <p className="panel__hint">{vi.canvas.info.none}</p>
          )}
        </div>
      </div>
    </aside>
  );
}
