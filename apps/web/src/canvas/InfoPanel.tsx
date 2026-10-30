import type { ReactNode } from 'react';
import type { FileError } from '@studio/contract';
import { vi } from '../i18n/vi.js';
import { Icon } from '../shell/Icon.js';
import type { FrameInfo } from './frame-info.js';

export type RightTab = 'inspect' | 'comment' | 'info';

const TABS: ReadonlyArray<{ id: RightTab; label: string }> = [
  { id: 'inspect', label: vi.canvas.inspectTab },
  { id: 'comment', label: vi.canvas.commentTab },
  { id: 'info', label: vi.canvas.infoTab },
];

interface InfoPanelProps {
  tab: RightTab;
  onTab: (tab: RightTab) => void;
  /** Nội dung tab Inspect. */
  inspect: ReactNode;
  /** Nội dung tab Góp ý và số góp ý mở (hiện cạnh tên tab khi > 0). */
  comment: ReactNode;
  openComments: number;
  frame: FrameInfo | null;
  sectionName: string | undefined;
  errors: readonly FileError[];
  hidden: boolean;
}

/** Panel phải 304: tab Inspect, Góp ý và Thông tin; tab Kiểm thêm ở mốc sau. */
export function InfoPanel({ tab, onTab, inspect, comment, openComments, frame, sectionName, errors, hidden }: InfoPanelProps) {
  return (
    <aside className="panel panel--right" aria-label={vi.canvas.rightPanel} aria-hidden={hidden || undefined} inert={hidden || undefined}>
      <div className="tabs">
        <div className={`seg seg--boxed seg--thumb seg--fill seg--n${TABS.length}`} role="tablist" aria-label={vi.canvas.tabs} style={{ ['--n' as string]: TABS.length, ['--i' as string]: TABS.findIndex((item) => item.id === tab) }}>
          {TABS.map((item) => (
            <button key={item.id} className="seg__item" role="tab" aria-selected={item.id === tab} type="button" id={`tb-${item.id}`} aria-controls={`tp-${item.id}`} onClick={() => onTab(item.id)}>
              {item.label}
              {item.id === 'comment' && openComments > 0 && <span className="seg__count" aria-label={vi.comments.openCount(openComments)}>{openComments}</span>}
              {item.id === 'info' && errors.length > 0 && <span className="warn-chip" aria-label={vi.canvas.schemaWarn}><Icon name="warn" size={12} /></span>}
            </button>
          ))}
          <span className="seg__thumb" aria-hidden="true" />
        </div>
      </div>
      <div className="panel__body">
        {tab === 'inspect' && <div className="tabpanel" role="tabpanel" id="tp-inspect" aria-labelledby="tb-inspect">{inspect}</div>}
        {tab === 'comment' && <div className="tabpanel" role="tabpanel" id="tp-comment" aria-labelledby="tb-comment">{comment}</div>}
        <div className="tabpanel" role="tabpanel" id="tp-info" aria-labelledby="tb-info" hidden={tab !== 'info'}>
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
