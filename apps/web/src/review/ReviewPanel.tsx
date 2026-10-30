import { useState } from 'react';
import type { ReviewFix, ReviewRoundFrame } from '@studio/contract';
import { vi } from '../i18n/vi.js';
import { Icon } from '../shell/Icon.js';
import { FIX_STATUS_ICON, LowMark, SEVERITY_ICON, VerdictChip } from './parts.js';
import { CRITERIA, PASS_SCORE, groupFixes } from './summary.js';

interface ReviewPanelProps {
  /** Số vòng đang xem; `null` khi project chưa có vòng nào. */
  round: number | null;
  /** Kết quả của frame đang chọn trong vòng; `null` khi chưa chọn frame. */
  item: ReviewRoundFrame | null;
  /** Tên hiển thị của frame (`S07 · Làm bài thi`). */
  name: string;
  /** Mở lớp phủ So sánh phiên bản; chưa có thì nút bị tắt. */
  onCompare?: () => void;
}

/** Tab Review ở panel phải: bảng 8 điểm, verdict và mục sửa theo mức của frame đang chọn. */
export function ReviewPanel({ round, item, name, onCompare }: ReviewPanelProps) {
  if (round === null) return <p className="panel__hint">{vi.review.emptyPanel}</p>;
  if (!item) return <p className="panel__hint">{vi.review.pickFrame(round)}</p>;
  const review = item.review;
  return (
    <div className="review-panel" aria-label={vi.review.panelAria(name)}>
      <section className="review-panel__grp">
        <div className="review-panel__title">
          <h2 className="text-subhead">{name}</h2>
          {review && <VerdictChip verdict={review.verdict} />}
        </div>
        <button type="button" className="btn btn--secondary btn--sm review-panel__compare" disabled={!onCompare} onClick={onCompare}>
          <Icon name="git-compare" />
          {vi.review.compare}
        </button>
      </section>
      {review ? (
        <>
          <section className="review-panel__grp">
            <span className="mono review-panel__version">{review.frameVersion}</span>
            <ul className="rubric" aria-label={vi.review.scoresAria}>
              {CRITERIA.map((criterion) => {
                const score = review.scores[criterion];
                const low = score < PASS_SCORE;
                return (
                  <li key={criterion} className={`rubric__row${low ? ' rubric__row--low' : ''}`}>
                    <span className="rubric__name">{vi.review.criteria[criterion].label}</span>
                    <span className="rubric__val">{low && <LowMark />}{score}</span>
                  </li>
                );
              })}
            </ul>
            <p className="review-panel__note">{vi.review.threshold}</p>
          </section>
          <dl className="info review-panel__info">
            <dt>{vi.review.reviewer}</dt>
            <dd className="mono">{review.reviewer}</dd>
            {review.notes && (<><dt>{vi.review.notes}</dt><dd>{review.notes}</dd></>)}
          </dl>
          <section className="fixes" aria-label={vi.review.fixes}>
            <h3 className="fixes__title">{vi.review.fixes} <span className="mono">{review.fixes.length}</span></h3>
            {review.fixes.length === 0 ? <p className="panel__hint">{vi.review.noFixes}</p> : groupFixes(review.fixes).map((group) => <FixGroup key={group.severity} severity={group.severity} fixes={group.fixes} />)}
          </section>
        </>
      ) : (
        <p className="review-panel__note">{vi.review.unscoredPanel(round)}</p>
      )}
    </div>
  );
}

function FixGroup({ severity, fixes }: { severity: ReviewFix['severity']; fixes: ReviewFix[] }) {
  const [open, setOpen] = useState(true);
  return (
    <div className="cgroup">
      <button type="button" className="cgroup__head" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <Icon name={SEVERITY_ICON[severity]} className={`sev sev--${severity}`} />
        <span className="cgroup__label">{vi.review.severity[severity]}</span>
        <span className="cgroup__count">{fixes.length}</span>
        <Icon name="chev" size={12} className="cgroup__chev" />
      </button>
      <div className="cgroup__body">
        {fixes.map((fix) => (
          <div key={fix.id} className="fix" data-fix={fix.id}>
            <div className="fix__head">
              <span className="mono fix__node"><span className="fix__id">{fix.id}</span> {fix.node}</span>
              <span className={`status status--${fix.status}`}><Icon name={FIX_STATUS_ICON[fix.status]} size={12} />{vi.review.fixStatus[fix.status]}</span>
            </div>
            <p className="fix__text">{fix.problem}</p>
            <p className="fix__prop">{vi.review.proposal(fix.proposal)}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
