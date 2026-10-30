import * as Dialog from '@radix-ui/react-dialog';
import { Check, CircleAlert, Clock, Copy, Eye, Power, Wifi, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { vi } from '../i18n/vi.js';
import { QrCode } from './QrCode.js';
import { formatHms } from './useLanSession.js';
import type { LanSession } from './useLanSession.js';
import './lan.css';

const t = vi.lan;
const COPIED_MS = 2000;
// Visible tail of the URL in the middle-truncated link field.
const LINK_TAIL = 16;

interface LanDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  session: LanSession;
  projectName: string;
  /** Receives focus when the dialog closes (the Share button). */
  returnFocusRef: RefObject<HTMLButtonElement | null>;
}

export function LanDialog({ open, onOpenChange, session, projectName, returnFocusRef }: LanDialogProps) {
  const { state, remaining, busy, error, refresh, enable, disable, clearError } = session;
  const on = state?.enabled === true;
  const primaryRef = useRef<HTMLButtonElement>(null);
  const [copied, setCopied] = useState(false);

  // Each opening shows the server state.
  useEffect(() => {
    if (!open) return;
    clearError();
    void refresh();
  }, [open, refresh, clearError]);

  // Keep focus on the primary button when the dialog switches between off and on.
  useEffect(() => {
    if (open) primaryRef.current?.focus();
  }, [open, on]);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // Clipboard denied: the full URL stays visible in the field and its title.
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="scrim lan-scrim">
          <Dialog.Content
            className="dialog lan-dialog"
            aria-describedby={undefined}
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              primaryRef.current?.focus();
            }}
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              returnFocusRef.current?.focus();
            }}
          >
            <div className="dialog__header">
              <Dialog.Title className="dialog__title">{t.title}</Dialog.Title>
              <Dialog.Close className="btn btn--icon btn--sm" type="button" aria-label={t.closeEsc}>
                <X className="icon" aria-hidden />
              </Dialog.Close>
            </div>

            {on ? (
              <div className="dialog__body lan-on">
                <div className="qr-wrap">
                  <QrCode value={state.url} label={t.qrLabel} />
                  <p className="lan-note">{t.qrNote}</p>
                </div>
                <div className="field">
                  <span className="field__label" id="lan-link-label">
                    {t.link}
                  </span>
                  <div className="linkrow">
                    <span
                      className="field__control"
                      tabIndex={0}
                      role="textbox"
                      aria-readonly="true"
                      aria-labelledby="lan-link-label"
                      title={state.url}
                      data-value={state.url}
                    >
                      <span className="midtrunc mono">
                        <span className="midtrunc__start">{state.url.slice(0, -LINK_TAIL)}</span>
                        <span className="midtrunc__end">{state.url.slice(-LINK_TAIL)}</span>
                      </span>
                    </span>
                    <button
                      className={`btn btn--secondary${copied ? ' is-copied' : ''}`}
                      type="button"
                      onClick={() => void copy(state.url)}
                    >
                      {copied ? <Check className="icon" aria-hidden /> : <Copy className="icon" aria-hidden />}
                      <span>{copied ? t.copied : t.copy}</span>
                    </button>
                  </div>
                </div>
                <div className="countdown">
                  <Clock className="icon" aria-hidden />
                  <span>{t.autoOffIn}</span>{' '}
                  <span className="countdown__val">{formatHms(remaining ?? 0)}</span>
                </div>
              </div>
            ) : (
              <div className="dialog__body">
                <p className="dialog__text">{t.intro(projectName)}</p>
                <ul className="lan-facts">
                  <li>
                    <span className="icon-box">
                      <Wifi className="icon" aria-hidden />
                    </span>
                    <span>{t.factWifi}</span>
                  </li>
                  <li>
                    <span className="icon-box">
                      <Eye className="icon" aria-hidden />
                    </span>
                    <span>{t.factReadOnly}</span>
                  </li>
                  <li>
                    <span className="icon-box">
                      <Clock className="icon" aria-hidden />
                    </span>
                    <span>{t.factAutoOff}</span>
                  </li>
                </ul>
                <p className="lan-note">{t.note}</p>
                {error && (
                  <p className="lan-error" role="alert">
                    <CircleAlert className="icon" aria-hidden />
                    <span>{error === 'LAN_NO_NETWORK' ? t.errorNoNetwork : t.errorGeneric}</span>
                  </p>
                )}
              </div>
            )}

            <div className="dialog__footer">
              <Dialog.Close className="btn btn--secondary" type="button">
                {t.close}
              </Dialog.Close>
              {on ? (
                <button
                  ref={primaryRef}
                  className="btn btn--primary btn--glow"
                  type="button"
                  aria-busy={busy || undefined}
                  onClick={() => void disable()}
                >
                  <Power className="icon" aria-hidden />
                  {t.disable}
                </button>
              ) : (
                <button
                  ref={primaryRef}
                  className="btn btn--primary btn--glow"
                  type="button"
                  aria-busy={busy || undefined}
                  onClick={() => void enable()}
                >
                  {t.enable}
                </button>
              )}
            </div>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
