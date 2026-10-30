import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, api } from '../api/client.js';
import { vi } from '../i18n/vi.js';
import { Dialog } from '../shell/Dialog.js';
import { Icon } from '../shell/Icon.js';
import { SEVERITY_CHIP, SEVERITY_CLASS, SEVERITY_ICON, type Severity } from './view.js';

/** Vi phạm cần miễn trừ (Chặn hoặc Nên sửa). `node` là node của vi phạm, hoặc node gốc của frame khi vi phạm không có node. */
export interface WaiverTarget {
  frame: string;
  rule: string;
  severity: Severity;
  theme: string;
  node: string;
  message: string;
  measured?: unknown;
  expected?: unknown;
}

const show = (value: unknown): string => (value === undefined ? vi.checks.noValue : typeof value === 'string' ? value : JSON.stringify(value));

interface WaiverDialogProps {
  workspace: string;
  project: string;
  target: WaiverTarget;
  onClose: () => void;
  /** Gọi sau khi server đã ghi miễn trừ. */
  onDone: (target: WaiverTarget) => void;
}

/** Hộp thoại Miễn trừ: tóm tắt lỗi, ô Lý do bắt buộc. Lý do rỗng thì báo lỗi và không gọi API. */
export function WaiverDialog({ workspace, project, target, onClose, onDone }: WaiverDialogProps) {
  const [reason, setReason] = useState('');
  const [empty, setEmpty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => area.current?.focus(), []);

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (busy) return;
    if (reason.trim() === '') {
      setEmpty(true);
      area.current?.focus();
      return;
    }
    setBusy(true);
    setFailed(false);
    try {
      await api.addWaiver(workspace, project, target.frame, { rule: target.rule, node: target.node, reason: reason.trim() });
      onDone(target);
      onClose();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'REASON_REQUIRED') setEmpty(true);
      else setFailed(true);
      setBusy(false);
    }
  };

  const error = empty ? vi.waiver.reasonEmpty : failed ? vi.waiver.failed : null;
  return (
    <Dialog
      title={vi.waiver.title}
      onClose={onClose}
      onSubmitShortcut={() => void submit()}
      footer={
        <>
          <button className="btn btn--secondary" type="button" onClick={onClose}>{vi.waiver.cancel}</button>
          <button className="btn btn--primary btn--glow" type="submit" form="waiver-form" aria-busy={busy} disabled={busy}>
            {busy ? vi.waiver.submitting : vi.waiver.submit}
            {!busy && <span className="kbd" aria-hidden="true">⌘↵</span>}
          </button>
        </>
      }
    >
      <form className="dialog__body waiver-form" id="waiver-form" noValidate onSubmit={submit}>
        <div className="sum" aria-label={vi.waiver.summary} data-testid="waiver-summary">
          <div className="sum__top">
            <Icon name={SEVERITY_ICON[target.severity]} className={`sev ${SEVERITY_CLASS[target.severity]}`} />
            <span className="mono sum__rule" data-testid="waiver-rule">{target.rule}</span>
            <span className={`chip ${SEVERITY_CHIP[target.severity]}`} data-testid="waiver-severity"><Icon name={SEVERITY_ICON[target.severity]} />{vi.checks.severity[target.severity]}</span>
            <span className="tag-theme"><Icon name={target.theme === 'dark' ? 'moon' : 'sun'} size={12} />{vi.checks.themeName(target.theme)}</span>
          </div>
          <div className="sum__desc"><span>{target.message}</span><span className="mono fg-secondary">{target.node}</span></div>
          <dl className="sum__nums">
            <div className="measure__cell measure__cell--bad"><dt>{vi.checks.fieldMeasured}</dt><dd className="mono mono--strong">{show(target.measured)}</dd></div>
            <div className="measure__cell"><dt>{vi.checks.fieldExpected}</dt><dd className="mono mono--strong">{show(target.expected)}</dd></div>
          </dl>
        </div>
        <div className={`field${error ? ' field--error' : ''}`}>
          <label className="field__label" htmlFor="waiver-reason">{vi.waiver.reasonLabel} <b>{vi.waiver.reasonRequired}</b></label>
          <span className="field__control field__control--area">
            <textarea
              className="field__textarea"
              id="waiver-reason"
              ref={area}
              rows={4}
              value={reason}
              placeholder={vi.waiver.reasonPlaceholder}
              aria-required="true"
              aria-invalid={error ? 'true' : undefined}
              aria-describedby="waiver-error waiver-hint"
              onChange={(event) => {
                setReason(event.target.value);
                if (event.target.value.trim() !== '') setEmpty(false);
                setFailed(false);
              }}
            />
          </span>
          <span className="field__error" id="waiver-error" role="alert">
            <Icon name="alert" size={12} />
            {error}
          </span>
          <span className="field__hint" id="waiver-hint">{vi.waiver.reasonHint}</span>
        </div>
        <div className="dialog__note">
          <Icon name="file" size={12} />
          <span className="mono">{vi.waiver.target(target.frame.split('@')[0] as string)}</span>
        </div>
      </form>
    </Dialog>
  );
}
