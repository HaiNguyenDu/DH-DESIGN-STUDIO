import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { relativeTime } from '../api/relative-time.js';
import type { FrameInfo } from '../canvas/frame-info.js';
import { vi } from '../i18n/vi.js';
import { COPIED_MS } from '../inspect/CopyValue.js';
import { Icon } from '../shell/Icon.js';
import { Segmented } from '../shell/Segmented.js';
import type { CommentsState } from './comment-store.js';
import { frameCode, frameWhere } from './frame-label.js';
import { commentsMarkdown } from './markdown.js';
import { AgentBadge, PinNumber, StatusChip } from './parts.js';
import { formatFull } from './time.js';
import { authorOptions, countThreads, DEFAULT_FILTER, filterThreads, type StatusFilter, type ThreadFilter } from './threads.js';

interface CommentsPanelProps {
  state: CommentsState;
  /** Frame của mọi page: tên hiện trong hàng thread và trong bộ lọc frame. */
  frames: readonly FrameInfo[];
  filter: ThreadFilter;
  onFilter: (filter: ThreadFilter) => void;
  openId: string | null;
  /** Bấm một hàng: camera bay tới ghim rồi mở popover. */
  onOpen: (id: string) => void;
}

const Count = ({ value }: { value: number }) => <span className="seg__count seg__count--outline">{value}</span>;

/** Panel Góp ý (AC31, AC32): lọc trạng thái, frame, người viết; danh sách mới nhất trước; Chép cho agent. */
export function CommentsPanel({ state, frames, filter, onFilter, openId, onOpen }: CommentsPanelProps) {
  const id = useId();
  const { comments, pins, numbers } = state;
  const byId = useMemo(() => new Map(frames.map((frame) => [frame.id, frame])), [frames]);
  const counts = countThreads(comments, filter);
  const threads = filterThreads(comments, filter);
  const authors = useMemo(() => authorOptions(comments), [comments]);
  const markdown = useMemo(
    () => commentsMarkdown(comments, frames.map((frame) => ({ id: frame.id, code: frameCode(frame), title: frame.title })), (commentId) => pins[commentId]?.changed ?? false),
    [comments, frames, pins],
  );
  const none = comments.length === 0;

  const [copied, setCopied] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(markdown.text);
    } catch {
      return;
    }
    setCopied(markdown.count);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(null), COPIED_MS);
  };

  const t = vi.comments;
  return (
    <>
      <div className="cfilter">
        <Segmented<StatusFilter>
          label={t.filterStatus}
          value={filter.status}
          fill
          onChange={(status) => onFilter({ ...filter, status })}
          options={[
            { value: 'open', label: <>{t.statusOpen} <Count value={counts.open} /></> },
            { value: 'fixed', label: <>{t.statusFixed} <Count value={counts.fixed} /></> },
            { value: 'all', label: <>{t.statusAll} <Count value={counts.all} /></> },
          ]}
        />
        <div className="cfilter__selects">
          <div className={`field field--sm${none ? ' field--disabled' : ''}`}>
            <label className="sr-only" htmlFor={`${id}-frame`}>{t.frameFilter}</label>
            <div className="field__control">
              <select id={`${id}-frame`} className={`field__select${filter.frame ? ' is-strong' : ''}`} disabled={none} value={filter.frame} onChange={(event) => onFilter({ ...filter, frame: event.target.value })}>
                <option value="">{t.allFrames}</option>
                {frames.map((frame) => <option key={frame.id} value={frame.id}>{frameWhere(frame)}</option>)}
              </select>
              <Icon name="chev" className="field__chevron" />
            </div>
          </div>
          <div className={`field field--sm${none ? ' field--disabled' : ''}`}>
            <label className="sr-only" htmlFor={`${id}-author`}>{t.authorFilter}</label>
            <div className="field__control">
              <select id={`${id}-author`} className={`field__select${filter.author ? ' is-strong' : ''}`} disabled={none} value={filter.author} onChange={(event) => onFilter({ ...filter, author: event.target.value })}>
                <option value="">{t.allAuthors}</option>
                {authors.map((author) => <option key={author.value} value={author.value}>{t.authorOption(author.name ?? t.agent)}</option>)}
              </select>
              <Icon name="chev" className="field__chevron" />
            </div>
          </div>
        </div>
        <div className="cfilter__copy">
          <button
            type="button"
            className={`btn btn--secondary btn--sm btn--block${copied !== null ? ' is-copied' : ''}`}
            disabled={markdown.count === 0}
            title={markdown.count === 0 ? t.copyDisabled : t.copyTitle}
            aria-live="polite"
            data-testid="copy-for-agent"
            onClick={() => void copy()}
          >
            <Icon name={copied !== null ? 'check' : 'copy'} />
            {copied !== null ? t.copiedCount(copied) : t.copyForAgent}
          </button>
          <span className="copy-note">{copied !== null ? t.copiedNote : t.copyHint}</span>
        </div>
      </div>
      <div role="region" aria-label={t.panel}>
        {threads.length > 0 && (
          <ul className="tlist" data-testid="thread-list">
            {threads.map((comment) => {
              const frame = byId.get(comment.frame);
              const position = pins[comment.id];
              const changed = position?.changed ?? false;
              const [first] = comment.messages;
              const replies = comment.messages.length - 1;
              return (
                <li key={comment.id} data-thread={comment.id} data-status={comment.status}>
                  <button type="button" className={`trow${comment.status === 'closed' ? ' trow--closed' : ''}`} aria-current={openId === comment.id || undefined} onClick={() => onOpen(comment.id)}>
                    <span className={`pin pin--static pin--sm${changed ? ' pin--orphan' : ''}${comment.status === 'closed' ? ' pin--closed' : ''}`} aria-hidden="true">
                      <PinNumber number={numbers.get(comment.id) ?? 0} status={comment.status} />
                    </span>
                    <span className="trow__main">
                      <span className="trow__head">
                        <span className={`trow__where${changed ? ' trow__where--text' : ' mono'}`}>
                          <span data-testid="thread-frame">{frame ? (changed ? frameWhere(frame) : frameCode(frame)) : comment.frame}</span>
                          {' '}
                          <span className="trow__node" data-testid="thread-node">{changed ? '' : comment.anchor.node}</span>
                        </span>
                        <time className="trow__time" dateTime={comment.createdAt} title={formatFull(comment.createdAt)}>{relativeTime(comment.createdAt)}</time>
                      </span>
                      <span className="trow__text">{first?.body}</span>
                      {changed && (
                        <span className="trow__anchor" data-testid="thread-changed">
                          <Icon name="unlink" size={12} />
                          {t.anchorChanged}
                          <span className="mono anchor-old">{comment.anchor.node}</span>
                        </span>
                      )}
                      {changed && comment.anchor.textQuote && <span className="trow__quote">{`“${comment.anchor.textQuote}”`}</span>}
                      <span className="trow__foot">
                        <span className="trow__author">
                          {comment.createdBy.name}
                          {comment.createdBy.kind === 'agent' && <AgentBadge />}
                        </span>
                        <StatusChip status={comment.status} />
                        {replies > 0 && (
                          <span className="trow__replies">
                            <Icon name="msg-circle" size={12} />
                            {replies}
                            <span className="sr-only"> {t.repliesLabel}</span>
                          </span>
                        )}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {none && (
          <div className="list-empty" data-testid="comments-empty">
            <p className="list-empty__title">{t.emptyTitle}</p>
            <p className="list-empty__text">{t.emptyBefore} <span className="kbd kbd--box">C</span> {t.emptyAfter}</p>
          </div>
        )}
        {!none && threads.length === 0 && (
          <div className="list-empty" data-testid="comments-filter-empty">
            <p className="list-empty__title">{t.filterEmptyTitle}</p>
            <button type="button" className="btn btn--secondary btn--sm" onClick={() => onFilter({ ...DEFAULT_FILTER, status: 'all' })}>
              <Icon name="x" />
              {t.clearFilters}
            </button>
          </div>
        )}
      </div>
    </>
  );
}
