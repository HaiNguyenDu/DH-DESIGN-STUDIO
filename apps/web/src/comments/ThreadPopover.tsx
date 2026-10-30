import { useEffect, useId, useRef, useState } from 'react';
import type { Comment } from '@studio/contract';
import { api } from '../api/client.js';
import { vi } from '../i18n/vi.js';
import { Icon } from '../shell/Icon.js';
import { AgentBadge, STATUS_LABEL, StatusChip, TimeStamp } from './parts.js';
import { reasonOf, visibleMessages } from './threads.js';

interface ThreadPopoverProps {
  comment: Comment;
  number: number;
  /** Mã màn của frame (`S07`). */
  code: string;
  /** Phần tử neo không còn trong frame. */
  changed: boolean;
  workspace: string;
  project: string;
  /** Góp ý vừa đổi (phản hồi của server). */
  onUpdate: (comment: Comment) => void;
  onHide: () => void;
}

/** Popover thread (AC26): tin, ô trả lời và các nút theo trạng thái. Focus được bẫy và Esc do khung popover xử lý. */
export function ThreadPopover({ comment, number, code, changed, workspace, project, onUpdate, onHide }: ThreadPopoverProps) {
  const id = useId();
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const { status, anchor } = comment;
  const messages = visibleMessages(comment);
  const reason = reasonOf(comment);

  // Tin mới (của agent hay của mình) thì cuộn tới tin cuối.
  useEffect(() => {
    const element = body.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [comment.messages.length]);

  const run = async (action: () => Promise<Comment>, onDone?: () => void) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      onUpdate(await action());
      onDone?.();
    } catch {
      setError(vi.comments.actionFailed);
    } finally {
      setBusy(false);
    }
  };

  const text = reply.trim();
  const send = () => text && run(() => api.addCommentMessage(workspace, project, comment.id, text), () => setReply(''));
  const setStatus = (next: Comment['status']) => run(() => api.setCommentStatus(workspace, project, comment.id, { status: next }));
  // `wontfix` cần lý do: lấy từ ô trả lời.
  const wontfix = () => {
    if (!text) {
      setError(vi.comments.reasonNeeded);
      field.current?.focus();
      return;
    }
    void run(() => api.setCommentStatus(workspace, project, comment.id, { status: 'wontfix', reason: text }), () => setReply(''));
  };

  return (
    <div className="popover" role="dialog" aria-label={vi.comments.threadAria(number, STATUS_LABEL[status], changed ? vi.comments.anchorChanged : anchor.node)}>
      <div className="popover__head">
        <StatusChip status={status} />
        {changed ? (
          <span className="status status--anchor">
            <Icon name="unlink" size={12} />
            {vi.comments.anchorChanged}
          </span>
        ) : (
          <span className="popover__where mono">
            {code} <span className="trow__node">{anchor.node}</span>
          </span>
        )}
        <span className="kbd popover__esc">Esc</span>
        <button type="button" className="btn btn--icon btn--sm" aria-label={vi.comments.hide} title={vi.comments.hideTip} onClick={onHide}>
          <Icon name="x" />
        </button>
      </div>
      <div className="popover__body" ref={body}>
        {changed && (
          <div className="anchor-note">
            <span className="anchor-note__head"><Icon name="unlink" size={12} />{vi.comments.anchorOld}</span>
            <span className="mono anchor-old" data-testid="anchor-old">{anchor.node}</span>
            {anchor.textQuote && <p className="quote">{`“${anchor.textQuote}”`}</p>}
            <span className="anchor-note__text">{vi.comments.anchorKept}</span>
          </div>
        )}
        {messages.map((message) => (
          <div className="msg" key={message.id}>
            <div className="msg__head">
              <span className="msg__author">{message.author.name}</span>
              {message.author.kind === 'agent' && <AgentBadge />}
              <TimeStamp iso={message.at} className="msg__time" />
            </div>
            <p className="msg__body">{message.body}</p>
          </div>
        ))}
        {status === 'fixed' && comment.resolution && (
          <span className="resolution">
            <Icon name="check" size={12} />
            {vi.comments.fixedBy(comment.resolution.by.name)} <span className="mono">{comment.resolution.frameVersion}</span>
          </span>
        )}
        {reason && (
          <div className="reason">
            <span className="reason__label">{vi.comments.reasonLabel}</span>
            <p className="reason__text">{reason.body}</p>
          </div>
        )}
      </div>
      <div className={`popover__foot${status === 'open' ? ' reply' : ''}`}>
        {status === 'open' && (
          <div className={`field${error ? ' field--error' : ''}`}>
            <label className="sr-only" htmlFor={`${id}-reply`}>{vi.comments.replyLabel}</label>
            <div className="field__control field__control--area">
              <textarea
                id={`${id}-reply`}
                ref={field}
                className="field__textarea"
                data-autofocus
                placeholder={vi.comments.reply}
                value={reply}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? `${id}-error` : undefined}
                onChange={(event) => {
                  setReply(event.target.value);
                  setError(null);
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  void send();
                }}
              />
            </div>
            {error && <span className="field__error" id={`${id}-error`} role="alert"><Icon name="alert" />{error}</span>}
          </div>
        )}
        {status !== 'open' && error && (
          <span className="field__error field__error--on" role="alert"><Icon name="alert" />{error}</span>
        )}
        <div className="popover__actions">
          {status === 'open' && (
            <>
              <span className="popover__hints"><span className="kbd">Enter</span> {vi.comments.hintSend} · <span className="kbd">⇧Enter</span> {vi.comments.hintNewline}</span>
              <button type="button" className="btn btn--secondary btn--sm" disabled={busy} onClick={() => void setStatus('closed')}>
                <Icon name="ok" />
                {vi.comments.close}
              </button>
              <button type="button" className="btn btn--secondary btn--sm" disabled={busy} onClick={wontfix}>
                <Icon name="ban" />
                {vi.comments.wontfix}
              </button>
              <button type="button" className="btn btn--primary" disabled={busy || text === ''} onClick={() => void send()}>{vi.comments.reply}</button>
            </>
          )}
          {(status === 'fixed' || status === 'wontfix') && (
            <>
              <button type="button" className="btn btn--secondary" disabled={busy} onClick={() => void setStatus('open')}>{vi.comments.reopen}</button>
              <button type="button" className="btn btn--primary" disabled={busy} onClick={() => void setStatus('closed')}>{vi.comments.confirmClose}</button>
            </>
          )}
          {status === 'closed' && (
            <button type="button" className="btn btn--secondary" disabled={busy} onClick={() => void setStatus('open')}>{vi.comments.reopen}</button>
          )}
        </div>
      </div>
    </div>
  );
}
