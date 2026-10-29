import type { FileError } from '@studio/contract';
import { vi } from '../i18n/vi.js';
import { Icon } from '../shell/Icon.js';
import type { FrameInfo } from './frame-info.js';

interface InfoPanelProps {
  frame: FrameInfo | null;
  sectionName: string | undefined;
  errors: readonly FileError[];
  hidden: boolean;
}

/** Panel phải 304 ở mốc này chỉ có tab Thông tin; các tab Inspect, Góp ý, Kiểm thêm ở các mốc sau. */
export function InfoPanel({ frame, sectionName, errors, hidden }: InfoPanelProps) {
  return (
    <aside className="panel panel--right" aria-label={vi.canvas.rightPanel} aria-hidden={hidden || undefined} inert={hidden || undefined}>
      <div className="tabs">
        <div className="seg seg--boxed seg--thumb seg--fill seg--n1" role="tablist" aria-label={vi.canvas.tabs} style={{ ['--n' as string]: 1, ['--i' as string]: 0 }}>
          <button className="seg__item" role="tab" aria-selected="true" type="button" id="tb-info" aria-controls="tp-info">
            {vi.canvas.infoTab}
            {errors.length > 0 && <span className="warn-chip" aria-label={vi.canvas.schemaWarn}><Icon name="warn" size={12} /></span>}
          </button>
          <span className="seg__thumb" aria-hidden="true" />
        </div>
      </div>
      <div className="panel__body">
        <div className="tabpanel" role="tabpanel" id="tp-info" aria-labelledby="tb-info">
          {errors.length > 0 && (
            <div className="issue" role="alert">
              <div className="issue__head"><Icon name="alert" />{vi.canvas.schemaTitle}</div>
              {errors.map((error, index) => (
                <div key={index}>
                  <div className="issue__row"><span className="issue__key">{vi.canvas.schemaFile}</span><span className="mono">{error.file}</span></div>
                  {error.path && <div className="issue__row"><span className="issue__key">{vi.canvas.schemaField}</span><span className="mono">{error.path}</span></div>}
                  <div className="issue__row"><span className="issue__key">{vi.canvas.schemaMessage}</span><span className="mono">{error.message}</span></div>
                </div>
              ))}
              <div className="stale-note"><Icon name="info" />{vi.canvas.schemaStale}</div>
            </div>
          )}
          {frame ? (
            <>
              <div className="infohead"><h2 className="text-subhead">{frame.kind === 'screen' ? `${frame.code} · ${frame.title}` : frame.title}</h2></div>
              <dl className="info">
                {sectionName && (<><dt>{vi.canvas.info.section}</dt><dd>{sectionName}</dd></>)}
                <dt>{vi.canvas.info.size}</dt>
                <dd className="mono">{frame.width} × {frame.height}</dd>
                <dt>{vi.canvas.info.device}</dt>
                <dd>{frame.device}</dd>
                <dt>{vi.canvas.info.file}</dt>
                <dd className="mono" style={{ overflowWrap: 'anywhere' }}>{frame.file}</dd>
                {frame.version && (<><dt>{vi.canvas.info.version}</dt><dd className="mono">{frame.version}</dd></>)}
              </dl>
            </>
          ) : (
            errors.length === 0 && <p className="panel__hint">{vi.canvas.info.none}</p>
          )}
        </div>
      </div>
    </aside>
  );
}
