import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { WorkspaceSummary } from '@studio/contract';
import { ApiError, api } from '../api/client.js';
import { vi } from '../i18n/vi.js';
import { navigate, projectPath } from '../router.js';
import { Dialog } from '../shell/Dialog.js';
import { Icon } from '../shell/Icon.js';
import { Segmented } from '../shell/Segmented.js';
import { DEVICES, deviceList, devicesFor, platformsOf, type DeviceId, type PlatformChoice } from '../util/devices.js';
import { isValidSlug, slugify } from '../util/slug.js';

type ThemeChoice = 'light' | 'dark' | 'both';

interface NewProjectDialogProps {
  workspaces: WorkspaceSummary[];
  workspace: string;
  onClose: () => void;
}

/** Hộp thoại "Project mới" (US-02). Tạo xong mở thẳng canvas của project. */
export function NewProjectDialog({ workspaces, workspace: initialWorkspace, onClose }: NewProjectDialogProps) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [workspace, setWorkspace] = useState(initialWorkspace);
  const [language, setLanguage] = useState<'vi' | 'en'>('vi');
  const [platform, setPlatform] = useState<PlatformChoice>('android');
  const [device, setDevice] = useState<DeviceId>('android-medium');
  const [theme, setTheme] = useState<ThemeChoice>('both');
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => nameRef.current?.focus(), []);

  const effectiveSlug = slugEdited ? slug : slugify(name);
  const taken = serverError === 'SLUG_CONFLICT';
  const invalid = effectiveSlug !== '' && !isValidSlug(effectiveSlug);
  const canSubmit = name.trim() !== '' && effectiveSlug !== '' && !invalid && !busy;
  const slugError = taken ? vi.newProject.slugTaken : invalid ? vi.newProject.slugInvalid : serverError ? vi.newProject.failed : null;
  const deviceOptions = devicesFor(platform);
  const selected = DEVICES.find((option) => option.id === device);
  const workspaceName = workspaces.find((item) => item.slug === workspace)?.name ?? workspace;

  const changePlatform = (next: PlatformChoice) => {
    setPlatform(next);
    if (!devicesFor(next).some((option) => option.id === device)) setDevice(devicesFor(next)[0]?.id ?? device);
  };

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setServerError(null);
    try {
      const created = await api.createProject(workspace, {
        name: name.trim(),
        slug: effectiveSlug,
        platforms: platformsOf(platform),
        devices: deviceList(platform, device),
        defaultDevice: device,
        contentLanguage: language,
        themes: theme === 'both' ? ['light', 'dark'] : [theme],
      });
      navigate(projectPath(workspace, created.slug));
    } catch (error) {
      setServerError(error instanceof ApiError ? error.code : 'ERROR');
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={vi.newProject.title}
      onClose={onClose}
      onSubmitShortcut={() => void submit()}
      footer={
        <>
          <button className="btn btn--secondary" type="button" onClick={onClose}>{vi.newProject.cancel}</button>
          <button className="btn btn--primary btn--glow" type="submit" form="new-project-form" disabled={!canSubmit} aria-busy={busy}>
            {busy ? vi.newProject.creating : vi.newProject.create}
            {!busy && <span className="kbd" aria-hidden="true">⌘↵</span>}
          </button>
        </>
      }
    >
      <form className="dialog__body" id="new-project-form" noValidate onSubmit={submit}>
        <div className="field">
          <label className="field__label" htmlFor="np-name">{vi.newProject.nameLabel}</label>
          <span className="field__control">
            <input
              className="field__input"
              id="np-name"
              ref={nameRef}
              value={name}
              autoComplete="off"
              onChange={(event) => {
                setName(event.target.value);
                setServerError(null);
              }}
            />
          </span>
        </div>
        <div className={`field${slugError ? ' field--error' : ''}`}>
          <label className="field__label" htmlFor="np-slug">{vi.newProject.slugLabel}</label>
          <span className="field__control">
            <input
              className="field__input field__input--mono"
              id="np-slug"
              value={effectiveSlug}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={slugError ? 'true' : 'false'}
              aria-describedby="np-slug-error np-slug-path"
              onChange={(event) => {
                setSlug(event.target.value);
                setSlugEdited(true);
                setServerError(null);
              }}
            />
          </span>
          <span className="field__error" id="np-slug-error" role="alert">
            <Icon name="alert" />
            {slugError}
          </span>
          <span className="field__hint mono" id="np-slug-path">~/DesignStudio/workspaces/{workspace}/projects/{effectiveSlug || vi.createWorkspace.slugPlaceholder}</span>
        </div>
        <div className="form-grid">
          <div className="field">
            <label className="field__label" htmlFor="np-ws">{vi.newProject.workspace}</label>
            <span className="field__control">
              <select className="field__select" id="np-ws" value={workspace} onChange={(event) => setWorkspace(event.target.value)}>
                {workspaces.map((item) => <option key={item.slug} value={item.slug}>{item.name}</option>)}
              </select>
              <Icon name="chev" size={12} className="field__chevron" />
            </span>
          </div>
          <div className="field">
            <label className="field__label" htmlFor="np-lang">{vi.newProject.language}</label>
            <span className="field__control">
              <select className="field__select" id="np-lang" value={language} onChange={(event) => setLanguage(event.target.value as 'vi' | 'en')}>
                <option value="vi">{vi.newProject.languages.vi}</option>
                <option value="en">{vi.newProject.languages.en}</option>
              </select>
              <Icon name="chev" size={12} className="field__chevron" />
            </span>
          </div>
        </div>
        <div className="field">
          <span className="field__label" id="np-platform">{vi.newProject.platform}</span>
          <Segmented
            label={vi.newProject.platform}
            fill
            value={platform}
            onChange={changePlatform}
            options={[
              { value: 'android', label: vi.newProject.platforms.android },
              { value: 'ios', label: vi.newProject.platforms.ios },
              { value: 'both', label: vi.newProject.platforms.both },
            ]}
          />
        </div>
        <div className="field">
          <label className="field__label" htmlFor="np-device">{vi.newProject.defaultDevice}</label>
          <span className="field__control field__control--sel">
            <select className="field__select" id="np-device" value={device} onChange={(event) => setDevice(event.target.value as DeviceId)}>
              {deviceOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
            <span className="field__affix mono">{selected ? `${selected.width} × ${selected.height}` : ''}</span>
            <Icon name="chev" size={12} className="field__chevron" />
          </span>
        </div>
        <div className="field">
          <span className="field__label" id="np-theme">{vi.newProject.theme}</span>
          <Segmented
            label={vi.newProject.theme}
            fill
            value={theme}
            onChange={setTheme}
            options={[
              { value: 'light', label: vi.newProject.themes.light },
              { value: 'dark', label: vi.newProject.themes.dark },
              { value: 'both', label: vi.newProject.themes.both },
            ]}
          />
          <span className="field__hint">{vi.newProject.themeHint}</span>
        </div>
      </form>
      <span className="sr-only">{workspaceName}</span>
    </Dialog>
  );
}
