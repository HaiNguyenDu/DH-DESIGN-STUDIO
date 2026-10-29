import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, api } from '../api/client.js';
import { vi } from '../i18n/vi.js';
import { navigate, homePath } from '../router.js';
import { ConnectionBar } from '../shell/ConnectionBar.js';
import { Icon } from '../shell/Icon.js';
import { ThemeMenu } from '../shell/ThemeMenu.js';
import { isValidSlug, slugify } from '../util/slug.js';

/** Bước tạo workspace lần đầu (US: chưa có workspace thì Studio chỉ hiện bước này). */
export function CreateWorkspacePage({ onCreated, onCancel }: { onCreated: () => void; onCancel?: () => void }) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [editing, setEditing] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const slugRef = useRef<HTMLInputElement>(null);

  useEffect(() => nameRef.current?.focus(), []);
  useEffect(() => {
    if (editing) {
      slugRef.current?.focus();
      slugRef.current?.select();
    }
  }, [editing]);

  const effectiveSlug = slugEdited ? slug : slugify(name);
  const taken = serverError === 'SLUG_CONFLICT';
  const invalid = effectiveSlug !== '' && !isValidSlug(effectiveSlug);
  const canSubmit = name.trim() !== '' && effectiveSlug !== '' && !invalid && !busy;
  const errorText = taken ? vi.createWorkspace.slugTaken : invalid ? vi.createWorkspace.slugInvalid : serverError && serverError !== 'SLUG_CONFLICT' ? vi.createWorkspace.failed : null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setServerError(null);
    try {
      const workspace = await api.createWorkspace({ name: name.trim(), slug: effectiveSlug });
      onCreated();
      navigate(homePath(workspace.slug), { replace: true });
    } catch (error) {
      setServerError(error instanceof ApiError ? error.code : 'ERROR');
      setBusy(false);
    }
  };

  return (
    <div className="cw">
      <ConnectionBar />
      <header className="topbar">
        <div className="topbar__brand">{vi.app.title}</div>
        <span className="topbar__spacer" />
        <ThemeMenu />
      </header>
      <main className="cw__stage">
        <div className="cw__glow" aria-hidden="true" />
        <div className="cw__dots" aria-hidden="true" />
        <form className="onboard__card" noValidate aria-labelledby="cw-title" onSubmit={submit}>
          <div className="cw__head">
            <h1 className="onboard__title text-title" id="cw-title">{vi.createWorkspace.title}</h1>
            <p className="cw__desc text-body" id="cw-desc">{vi.createWorkspace.description}</p>
          </div>
          <div className="cw__form">
            <div className="field">
              <label className="field__label" htmlFor="cw-name">{vi.createWorkspace.nameLabel}</label>
              <span className="field__control">
                <input
                  className="field__input"
                  id="cw-name"
                  ref={nameRef}
                  value={name}
                  autoComplete="off"
                  placeholder={vi.createWorkspace.namePlaceholder}
                  aria-describedby="cw-desc"
                  onChange={(event) => {
                    setName(event.target.value);
                    setServerError(null);
                  }}
                />
              </span>
            </div>
            <div className={`field${errorText ? ' field--error' : ''}`}>
              <label className="field__label" htmlFor="cw-slug">{vi.createWorkspace.slugLabel}</label>
              <div className="row">
                <span className="field__control" style={{ flex: 1 }}>
                  <input
                    className="field__input field__input--mono"
                    id="cw-slug"
                    ref={slugRef}
                    value={effectiveSlug}
                    readOnly={!editing}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={vi.createWorkspace.slugPlaceholder}
                    aria-invalid={errorText ? 'true' : 'false'}
                    aria-describedby="cw-slug-error cw-slug-path"
                    onChange={(event) => {
                      setSlug(event.target.value);
                      setSlugEdited(true);
                      setServerError(null);
                    }}
                  />
                </span>
                <button className="btn btn--secondary btn--icon btn--sm has-tip" type="button" aria-label={vi.createWorkspace.editSlug} onClick={() => setEditing(true)}>
                  <Icon name="pencil" />
                  <span className="tooltip tip-end" role="tooltip">{vi.createWorkspace.editSlug}</span>
                </button>
              </div>
              <span className="field__error" id="cw-slug-error" role="alert">
                <Icon name="alert" />
                {errorText}
              </span>
              <span className="cw__path mono" id="cw-slug-path">
                <Icon name="folder" />
                <span>~/DesignStudio/workspaces/{effectiveSlug || vi.createWorkspace.slugPlaceholder}</span>
              </span>
            </div>
          </div>
          <div className="cw__actions">
            {onCancel && (
              <button className="btn btn--ghost" type="button" onClick={onCancel}>{vi.newProject.cancel}</button>
            )}
            <button className="btn btn--primary" id="create" type="submit" disabled={!canSubmit} aria-busy={busy}>
              {vi.createWorkspace.submit}
              <span className="kbd" aria-hidden="true">↵</span>
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
