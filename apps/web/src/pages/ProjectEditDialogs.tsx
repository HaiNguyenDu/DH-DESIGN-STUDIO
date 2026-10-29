import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { CanvasFrame, ProjectSummary } from '@studio/contract';
import { api, snapshotUrl } from '../api/client.js';
import { vi } from '../i18n/vi.js';
import { Dialog } from '../shell/Dialog.js';

export function RenameDialog({ workspace, project, onClose, onDone }: { workspace: string; project: ProjectSummary; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(project.name);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const canSubmit = name.trim() !== '' && name.trim() !== project.name && !busy;
  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    try {
      await api.patchProject(workspace, project.slug, { name: name.trim() });
      onDone();
      onClose();
    } catch {
      setError(true);
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={vi.rename.title}
      onClose={onClose}
      onSubmitShortcut={() => void submit()}
      footer={
        <>
          <button className="btn btn--secondary" type="button" onClick={onClose}>{vi.newProject.cancel}</button>
          <button className="btn btn--primary" type="submit" form="rename-form" disabled={!canSubmit}>{vi.rename.submit}</button>
        </>
      }
    >
      <form className="dialog__body" id="rename-form" noValidate onSubmit={submit}>
        <div className={`field${error ? ' field--error' : ''}`}>
          <label className="field__label" htmlFor="rn-name">{vi.rename.nameLabel}</label>
          <span className="field__control">
            <input className="field__input" id="rn-name" ref={input} value={name} autoComplete="off" onChange={(event) => { setName(event.target.value); setError(false); }} />
          </span>
          <span className="field__error" role="alert">{vi.rename.failed}</span>
        </div>
      </form>
    </Dialog>
  );
}

export function CoverDialog({ workspace, project, onClose, onDone }: { workspace: string; project: ProjectSummary; onClose: () => void; onDone: () => void }) {
  const [frames, setFrames] = useState<{ frames: CanvasFrame[]; theme: string } | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api.getCanvas(workspace, project.slug).then(
      (canvas) => !cancelled && setFrames({ frames: canvas.pages.flatMap((page) => page.frames).filter((frame) => frame.kind === 'screen'), theme: canvas.theme }),
      () => !cancelled && setFrames({ frames: [], theme: 'light' }),
    );
    return () => {
      cancelled = true;
    };
  }, [workspace, project.slug]);

  const choose = async (coverFrame: string | null) => {
    try {
      await api.patchProject(workspace, project.slug, { coverFrame });
      onDone();
      onClose();
    } catch {
      setError(true);
    }
  };

  return (
    <Dialog title={vi.cover.title} onClose={onClose} onSubmitShortcut={onClose} footer={<button className="btn btn--secondary" type="button" onClick={() => void choose(null)}>{vi.cover.none}</button>}>
      <div className="dialog__body">
        <p className="cw__desc">{frames ? vi.cover.hint : vi.cover.loading}</p>
        <div className="cover-grid">
          {frames?.frames.map((frame) => (
            <button key={frame.id} className="cover-option" type="button" aria-pressed={project.coverFrame === frame.id} onClick={() => void choose(frame.id)}>
              {frame.version && <img src={snapshotUrl(workspace, project.slug, frame.id, frame.version, frames.theme)} alt="" loading="lazy" />}
              <span className="mono">{frame.id}</span>
            </button>
          ))}
        </div>
        {error && <span className="field__error" role="alert" style={{ display: 'flex' }}>{vi.cover.failed}</span>}
      </div>
    </Dialog>
  );
}
