import { useId, useState } from 'react';
import { ApiError } from '../api/client.js';
import { vi } from '../i18n/vi.js';
import { Icon } from '../shell/Icon.js';

interface ComposerProps {
  /** `data-node` của phần tử được ghim. */
  node: string;
  /** Gửi nội dung; ném lỗi thì ô soạn giữ nguyên nội dung và hiện "Thử lại". */
  onSend: (body: string) => Promise<void>;
}

/** Server từ chối yêu cầu (4xx) thì nêu lý do; mất mạng hoặc server lỗi (5xx) thì báo server không phản hồi. */
const failure = (error: unknown) => (error instanceof ApiError && error.status < 500 ? vi.comments.sendFailedServer(error.message) : vi.comments.sendFailedNetwork);

/** Ô soạn góp ý mới (AC21, AC22): Enter gửi, ⇧Enter xuống dòng, lỗi giữ nội dung. Esc do khung popover xử lý. */
export function Composer({ node, onSend }: ComposerProps) {
  const id = useId();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    try {
      await onSend(body);
    } catch (caught) {
      setError(failure(caught));
      setSending(false);
    }
  };

  return (
    <div className="popover composer" role="dialog" aria-label={vi.comments.composerAria(node)}>
      <div className="popover__body">
        <div className="composer__for">
          <span className="composer__caption">{vi.comments.composerFor}</span>
          <span className="chip-target mono">{node}</span>
        </div>
        <div className={`field${error ? ' field--error' : ''}`}>
          <label className="sr-only" htmlFor={`${id}-body`}>{vi.comments.bodyLabel}</label>
          <div className="field__control field__control--area">
            <textarea
              id={`${id}-body`}
              className="field__textarea"
              data-autofocus
              rows={3}
              value={text}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${id}-error` : undefined}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
                event.preventDefault();
                void submit();
              }}
            />
          </div>
          {error && (
            <span className="field__error" id={`${id}-error`} role="alert">
              <Icon name="alert" />
              {error}
            </span>
          )}
        </div>
      </div>
      <div className="popover__foot">
        <div className="popover__actions">
          <span className="popover__hints">
            {!error && (
              <>
                <span className="kbd">Enter</span> {vi.comments.hintSend} · <span className="kbd">⇧Enter</span> {vi.comments.hintNewline} ·{' '}
              </>
            )}
            <span className="kbd">Esc</span> {vi.comments.hintCancel}
          </span>
          <button type="button" className="btn btn--primary" disabled={sending || (!error && text.trim() === '')} onClick={() => void submit()}>
            {error && <Icon name="rotate" />}
            {error ? vi.comments.retry : vi.comments.send}
          </button>
        </div>
      </div>
    </div>
  );
}
