import { useState } from 'react';
import type { ReviewRoundFrame, ReviewRoundSummary } from '@studio/contract';
import { snapshotUrl } from '../api/client.js';
import type { FrameInfo } from '../canvas/frame-info.js';
import { vi } from '../i18n/vi.js';
import { Icon } from '../shell/Icon.js';
import { CommandLine, LowMark, SevCounts, VerdictChip, VerdictMark, frameName } from './parts.js';
import { CRITERIA, PASS_SCORE, openCounts } from './summary.js';

/** Bề rộng frame trên lưới; chiều cao theo tỉ lệ thiết bị. */
const CARD_WIDTH = 208;

interface ReviewPageProps {
  workspace: string;
  project: string;
  /** Vòng đang xem; `null` khi project chưa có vòng nào (trạng thái rỗng). */
  round: ReviewRoundSummary | null;
  /** Đang tải lần đầu: chưa biết có vòng hay không, không hiện trạng thái rỗng. */
  loading: boolean;
  frames: ReadonlyMap<string, FrameInfo>;
  appTheme: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Câu lệnh mở vòng 1 ở trạng thái rỗng. */
  startCommand: string;
}

/** Page "Review vN": lưới ảnh chụp các màn của vòng, dưới mỗi màn là thẻ điểm 8 tiêu chí, verdict và số mục sửa còn mở. */
export function ReviewPage({ workspace, project, round, loading, frames, appTheme, selectedId, onSelect, startCommand }: ReviewPageProps) {
  if (loading) return <main className="canvas review-canvas" aria-label={vi.review.loading} aria-busy="true" />;
  if (!round) {
    return (
      <main className="canvas review-canvas" aria-label={vi.review.emptyTitle}>
        <div className="review-empty">
          <section className="empty empty--card" aria-labelledby="review-empty-title">
            <h2 className="empty__title" id="review-empty-title">{vi.review.emptyTitle}</h2>
            <p className="empty__text">{vi.review.emptyText}</p>
            <CommandLine text={startCommand} />
          </section>
        </div>
      </main>
    );
  }
  return (
    <main className="canvas review-canvas" aria-label={vi.review.pageName(round.round)}>
      <h2 className="review-canvas__title">{vi.review.roundName(round.round)}</h2>
      <div className="review-grid">
        {round.frames.map((item) => (
          <FrameCard
            key={item.frame}
            item={item}
            info={frames.get(item.frame)}
            round={round.round}
            workspace={workspace}
            project={project}
            appTheme={appTheme}
            selected={item.frame === selectedId}
            onSelect={() => onSelect(item.frame)}
          />
        ))}
      </div>
    </main>
  );
}

interface FrameCardProps {
  item: ReviewRoundFrame;
  info: FrameInfo | undefined;
  round: number;
  workspace: string;
  project: string;
  appTheme: string;
  selected: boolean;
  onSelect: () => void;
}

function FrameCard({ item, info, round, workspace, project, appTheme, selected, onSelect }: FrameCardProps) {
  const name = frameName(item.frame, info);
  const review = item.review;
  const height = info ? Math.round((CARD_WIDTH * info.height) / info.width) : CARD_WIDTH * 2;
  // Ảnh của phiên bản đã chấm; cache không còn ảnh đó thì lấy phiên bản hiện tại.
  const versions = [...new Set([review?.frameVersion, info?.version].filter((version): version is string => Boolean(version)))];
  const open = openCounts(item);
  const anyOpen = open.blocker + open.should + open.polish > 0;
  return (
    <div className={`review-frame${selected ? ' is-selected' : ''}`} data-review-frame={item.frame} style={{ width: CARD_WIDTH }}>
      <button type="button" className="review-frame__label" title={vi.review.selectFrame(name)} aria-pressed={selected} onClick={onSelect}>
        {info && info.kind !== 'system' ? (<><span className="mono">{info.parent ?? info.code}</span> · {info.title}</>) : name}
      </button>
      <div className="review-frame__box" role="img" aria-label={vi.review.snapshotAria(name, round)} style={{ height }} onClick={onSelect}>
        <Snapshot key={`${appTheme}:${versions.join()}`} urls={versions.map((version) => snapshotUrl(workspace, project, item.frame, version, appTheme, '1x'))} />
      </div>
      <div className={`scorecard${selected ? ' is-selected' : ''}`} role="group" aria-label={vi.review.cardAria(name, review ? vi.review.verdict[review.verdict] : vi.review.unscored)} onClick={onSelect}>
        {review ? (
          <>
            <ul className="scorecard__grid" aria-label={vi.review.scoresAria}>
              {CRITERIA.map((criterion) => {
                const score = review.scores[criterion];
                const low = score < PASS_SCORE;
                return (
                  <li key={criterion} className={`score${low ? ' score--low' : ''}`} title={vi.review.criteria[criterion].label}>
                    <span className="score__abbr">{vi.review.criteria[criterion].abbr}</span>
                    <span className="score__val">{low && <LowMark />}{score}</span>
                  </li>
                );
              })}
            </ul>
            <div className="scorecard__row"><VerdictChip verdict={review.verdict} /></div>
            <div className="sevline">
              {anyOpen ? (<><span>{vi.review.openLabel}</span><SevCounts counts={open} /></>) : <span>{vi.review.noOpen}</span>}
            </div>
          </>
        ) : (
          <div className="scorecard__row scorecard__none"><Icon name="dashed" size={12} />{vi.review.unscored}</div>
        )}
      </div>
    </div>
  );
}

/** Ảnh chụp 1x; ảnh lỗi thì thử đường dẫn kế, hết đường dẫn thì hiện "Chưa có ảnh". */
function Snapshot({ urls }: { urls: string[] }) {
  const [index, setIndex] = useState(0);
  const url = urls[index];
  if (!url) return <span className="review-frame__missing"><Icon name="image" />{vi.review.noSnapshot}</span>;
  return <img src={url} alt="" draggable={false} onError={() => setIndex((value) => value + 1)} />;
}

interface ReviewLayerTreeProps {
  round: ReviewRoundSummary | null;
  frames: ReadonlyMap<string, FrameInfo>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  filter: string;
}

/** Cây Layer của page Review: các màn của vòng, mỗi màn kèm icon verdict (chưa chấm thì vòng nét đứt). */
export function ReviewLayerTree({ round, frames, selectedId, onSelect, filter }: ReviewLayerTreeProps) {
  if (!round) return <p className="panel__hint">{vi.review.emptyTitle}</p>;
  const needle = filter.trim().toLowerCase();
  const items = round.frames.filter((item) => {
    const info = frames.get(item.frame);
    return !needle || `${item.frame} ${info?.title ?? ''}`.toLowerCase().includes(needle);
  });
  return (
    <div role="tree" aria-label={vi.canvas.layerTree}>
      <div className="tree-row tree-row--section" role="treeitem" aria-level={1} aria-expanded="true">
        <span className="tree-row__toggle"><Icon name="chev" size={12} /></span>
        <span className="tree-row__name">{vi.review.roundName(round.round)}</span>
        <span className="nav-row__count" aria-label={vi.review.roundCount(round.frames.length)}>{round.frames.length}</span>
      </div>
      {items.map((item) => {
        const info = frames.get(item.frame);
        return (
          <div
            key={item.frame}
            className="tree-row"
            role="treeitem"
            aria-level={2}
            aria-selected={item.frame === selectedId}
            data-frame-row={item.frame}
            tabIndex={0}
            onClick={() => onSelect(item.frame)}
            onKeyDown={(event) => (event.key === 'Enter' || event.key === ' ') && onSelect(item.frame)}
          >
            <span className="tree-row__code mono">{info?.kind === 'state' ? info.parent : item.frame}</span>
            <span className="tree-row__name">{info?.title ?? item.frame}</span>
            {item.review ? (
              <VerdictMark verdict={item.review.verdict} />
            ) : (
              <span className="vi-mark" role="img" aria-label={vi.review.unscored}><Icon name="dashed" /></span>
            )}
          </div>
        );
      })}
    </div>
  );
}
