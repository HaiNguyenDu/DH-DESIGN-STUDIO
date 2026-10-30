import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { relativeTime } from '../api/relative-time.js';
import type { FrameInfo } from '../canvas/frame-info.js';
import { vi } from '../i18n/vi.js';
import { COPIED_MS, CopyValue } from '../inspect/CopyValue.js';
import { Icon } from '../shell/Icon.js';
import { Segmented } from '../shell/Segmented.js';
import type { ChecksState, FrameResult } from './checks-store.js';
import {
  checkerErrors,
  countRows,
  frameRows,
  groupFrame,
  groupProject,
  latestRanAt,
  scopeState,
  SEVERITIES,
  SEVERITY_CLASS,
  SEVERITY_ICON,
  type CheckRow,
  type ScopeState,
  type Severity,
} from './view.js';

const clock = (iso: string): string => new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false });

/** Giá trị đo hoặc mong đợi của luật (JSON bất kỳ) thành chuỗi hiện ra. */
const show = (value: unknown): string => (value === undefined ? vi.checks.noValue : typeof value === 'string' ? value : JSON.stringify(value));

const ThemeTag = ({ theme }: { theme: string }) => {
  const name = vi.checks.themeName(theme);
  return (
    <span className="theme-tag theme-tag--icon" role="img" aria-label={name} title={name}>
      <Icon name={theme === 'dark' ? 'moon' : theme === 'light' ? 'sun' : 'theme'} />
    </span>
  );
};

/** Gợi ý sửa: token hay lời khuyên, bấm để chép; nút chép cao 28 px. */
function FixHint({ fix }: { fix: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(fix);
    } catch {
      return;
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), COPIED_MS);
  };
  return (
    <div className="fixhint">
      <span className="fixhint__label">{vi.checks.fixHint}</span>
      <div className={`idetail__row${copied ? ' is-copied-row' : ''}`}>
        <button type="button" className="fixhint__token" title={fix} onClick={copy}><span className="ival__text">{fix}</span></button>
        <button type="button" className="btn btn--icon btn--sm" aria-label={vi.checks.copyToken(fix)} onClick={copy}><Icon name={copied ? 'check' : 'copy'} /></button>
        <span className="copied-label" role="status"><Icon name="check" size={12} />{vi.checks.copied}</span>
      </div>
    </div>
  );
}

function Detail({ row, onWaive }: { row: CheckRow; onWaive?: (row: CheckRow) => void }) {
  const { finding } = row;
  return (
    <div className="idetail">
      {finding.node && (
        <div className="idetail__row">
          <CopyValue value={finding.node} mono ariaLabel={vi.checks.copyNode(finding.node)}>{finding.node}</CopyValue>
        </div>
      )}
      <dl className="measure">
        <div className="measure__cell measure__cell--bad"><dt>{vi.checks.fieldMeasured}</dt><dd className="mono mono--strong">{show(finding.measured)}</dd></div>
        <div className="measure__cell"><dt>{vi.checks.fieldExpected}</dt><dd className="mono mono--strong">{show(finding.expected)}</dd></div>
      </dl>
      {finding.fix && <FixHint fix={finding.fix} />}
      {onWaive && finding.severity !== 'hint' && (
        <div className="idetail__actions">
          <button type="button" className="btn btn--secondary btn--sm" style={{ marginLeft: 'auto' }} onClick={() => onWaive(row)}>{vi.checks.waive}</button>
        </div>
      )}
    </div>
  );
}

interface ItemProps {
  row: CheckRow;
  open: boolean;
  onToggle: (row: CheckRow) => void;
  onWaive?: (row: CheckRow) => void;
}

/** Dòng thu gọn (mã luật, mô tả ngắn, data-node, chip theme) và chi tiết khi mở. */
function Item({ row, open, onToggle, onWaive }: ItemProps) {
  const { finding } = row;
  const ref = useRef<HTMLDivElement>(null);
  // Mở dòng ở cuối danh sách dài thì cuộn để thấy cả phần chi tiết.
  useEffect(() => {
    if (open) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [open]);
  return (
    <div ref={ref} className="check-item" data-testid="check-row" data-rule={finding.rule} data-theme={finding.theme} data-node={finding.node} data-severity={finding.severity}>
      <button type="button" className="irow" aria-expanded={open} aria-label={vi.checks.rowAria(finding.rule, vi.checks.themeName(finding.theme))} onClick={() => onToggle(row)}>
        <Icon name={SEVERITY_ICON[finding.severity]} className={`sev ${SEVERITY_CLASS[finding.severity]}`} />
        <span className="irow__rule">{finding.rule}</span>
        <span className="irow__main">
          <span className="irow__desc" title={finding.message}>{finding.message}</span>
          {finding.node && <span className="irow__node mono">{finding.node}</span>}
        </span>
        <ThemeTag theme={finding.theme} />
      </button>
      {open && <Detail row={row} onWaive={onWaive} />}
    </div>
  );
}

/** Nhóm có thể gập; `open` là trạng thái đầu. */
function Group({ severity, label, count, defaultOpen = true, waived, children }: { severity?: Severity; label: string; count: number; defaultOpen?: boolean; waived?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={`cgroup${waived ? ' cgroup--waived' : ''}`} data-testid={waived ? 'group-waived' : `group-${severity}`}>
      <button type="button" className="cgroup__head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={waived ? 'check' : SEVERITY_ICON[severity ?? 'hint']} className={`sev${severity ? ` ${SEVERITY_CLASS[severity]}` : ''}`} />
        <span className="cgroup__label">{label}</span>
        <span className="cgroup__count">{count}</span>
        <Icon name="chev" size={12} className="cgroup__chev" />
      </button>
      <div className="cgroup__body">{children}</div>
    </section>
  );
}

function Waived({ row }: { row: CheckRow }) {
  const { finding } = row;
  return (
    <div className="waived" data-testid="waived-row" data-rule={finding.rule}>
      <div className="waived__head">
        <span className="irow__rule">{finding.rule}</span>
        <span className="irow__desc" title={finding.message}>{finding.message}</span>
        {finding.node && <span className="irow__node mono">{finding.node}</span>}
      </div>
      {finding.waiver && (
        <>
          <p className="waived__reason">{finding.waiver.reason}</p>
          <span className="waived__by">{vi.checks.waivedBy(finding.waiver.by, relativeTime(finding.waiver.at))}</span>
        </>
      )}
    </div>
  );
}

function Skeleton() {
  return (
    <>
      {[0, 1, 2].map((group) => (
        <div key={group} className="sk-group">
          <span className="skeleton skeleton--line" style={{ width: 96 }} />
          {[0, 1].map((line) => (
            <div key={line} className="sk-irow">
              <span className="skeleton skeleton--line-sm" style={{ width: 16 }} />
              <span className="skeleton skeleton--line" style={{ width: 72 }} />
              <span className="skeleton skeleton--line" style={{ flex: 1 }} />
            </div>
          ))}
        </div>
      ))}
    </>
  );
}

function Command({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return;
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), COPIED_MS);
  };
  return (
    <div className="command command--url">
      <span className="command__text">{text}</span>
      <button type="button" className={`btn btn--secondary btn--sm${copied ? ' is-copied' : ''}`} onClick={copy}>
        <Icon name={copied ? 'check' : 'copy'} />
        <span className="lbl">{copied ? vi.checks.copied : vi.checks.copyCommand}</span>
      </button>
    </div>
  );
}

interface CheckPanelProps {
  state: ChecksState;
  workspace: string;
  project: string;
  projectName: string;
  /** Frame đang chọn; không có thì panel hiện cả project. */
  frame: FrameInfo | null;
  /** Mọi frame của project (mã hiện trong nhóm theo frame). */
  frames: readonly FrameInfo[];
  /** Khoá của vi phạm đang mở. */
  openKey: string | null;
  /** Mở một vi phạm (camera bay tới, đổi theme, tô phần tử) hoặc `null` khi gập lại. */
  onOpen: (row: CheckRow | null) => void;
  /** Chạy lại bộ kiểm của các frame này. */
  onRerun: (frames: readonly string[]) => Promise<void>;
  /** Mở hộp thoại Miễn trừ; không có thì dòng mở rộng không có nút Miễn trừ. */
  onWaive?: (row: CheckRow) => void;
  /** Chỉ hiện nhóm Chặn (từ "Xem lỗi Chặn" ở thông báo bị từ chối); `onShowAll` bỏ lọc. */
  onlyBlock?: boolean;
  onShowAll?: () => void;
}

/** Panel Kiểm: vi phạm của frame đang chọn ở mọi theme (nhóm theo mức), hoặc của cả project (nhóm theo mức rồi theo frame). */
export function CheckPanel({ state, workspace, project, projectName, frame, frames, openKey, onOpen, onRerun, onWaive, onlyBlock = false, onShowAll }: CheckPanelProps) {
  const [theme, setTheme] = useState('all');
  const [rerunning, setRerunning] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const themes = state.themes;
  const filter = theme === 'all' || themes.includes(theme) ? theme : 'all';
  const scopeFrames = frame ? [frame.id] : Object.keys(state.frames);
  const results: (FrameResult | undefined)[] = scopeFrames.map((id) => state.frames[id]);
  const status: ScopeState = !state.loaded || (frame && !state.frames[frame.id]) ? 'running-first' : scopeState(results, themes);
  const ranAt = latestRanAt(results, themes);
  const codeOf = new Map(frames.map((candidate) => [candidate.id, candidate.code]));
  const scopeCode = frame ? frame.code : null;

  const toggle = (row: CheckRow) => onOpen(row.key === openKey ? null : row);
  const rerun = async () => {
    setRerunning(true);
    try {
      await onRerun(scopeFrames);
    } finally {
      setRerunning(false);
    }
  };
  const busy = rerunning || status === 'running' || status === 'running-first';

  // ↑ ↓ đi giữa các dòng lỗi; Enter và Space là hành vi sẵn có của nút.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const rows = Array.from(body.current?.querySelectorAll<HTMLElement>('.irow') ?? []);
    const index = rows.indexOf(document.activeElement as HTMLElement);
    if (rows.length === 0) return;
    event.preventDefault();
    rows[Math.max(0, Math.min(rows.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  };

  // Nội dung theo phạm vi.
  const errors = checkerErrors(results, themes);
  const frameGroups = frame ? groupFrame(frameRows(frame.id, state.frames[frame.id], themes, filter)) : null;
  const projectGroups = frame ? null : groupProject(state, filter);
  const levels = onlyBlock ? SEVERITIES.filter((level) => level === 'block') : SEVERITIES;
  const total = frameGroups
    ? levels.reduce((sum, level) => sum + (frameGroups[level] as CheckRow[]).length, 0) + (onlyBlock ? 0 : frameGroups.waived.length)
    : levels.reduce((sum, level) => sum + countRows((projectGroups as NonNullable<typeof projectGroups>)[level]), 0);

  const renderRows = (rows: readonly CheckRow[]) => rows.map((row) => <Item key={row.key} row={row} open={row.key === openKey} onToggle={toggle} onWaive={onWaive} />);

  let content: ReactNode;
  if (status === 'running-first') {
    content = <Skeleton />;
  } else if (total === 0 && status === 'error') {
    content = null;
  } else if (total === 0) {
    content = (
      <div className="check-clean">
        <div className="check-clean__line"><Icon name="ok" />{onlyBlock ? vi.checks.cleanBlock : vi.checks.clean}</div>
      </div>
    );
  } else if (frameGroups) {
    content = (
      <>
        {levels.map((level) => (
          <Group key={level} severity={level} label={vi.checks.severity[level]} count={frameGroups[level].length}>{renderRows(frameGroups[level])}</Group>
        ))}
        {!onlyBlock && frameGroups.waived.length > 0 && (
          <Group waived label={vi.checks.waivedGroup} count={frameGroups.waived.length}>{frameGroups.waived.map((row) => <Waived key={row.key} row={row} />)}</Group>
        )}
      </>
    );
  } else if (projectGroups) {
    content = (
      <>
        {levels.map((level) => (
          <Group key={level} severity={level} label={vi.checks.severity[level]} count={countRows(projectGroups[level])} defaultOpen={level === 'block'}>
            {projectGroups[level].map((group) => (
              <div key={group.frame}>
                <div className="cgroup__sub"><span className="mono">{codeOf.get(group.frame) ?? group.frame}</span>{group.rows.length}</div>
                {renderRows(group.rows)}
              </div>
            ))}
          </Group>
        ))}
      </>
    );
  }

  const failed = errors.length > 0 && status === 'error';
  const ref = `${workspace}/${project}`;
  const target = scopeCode ?? projectName;
  const meta =
    status === 'running-first'
      ? vi.checks.metaFirst
      : ranAt
        ? frame
          ? vi.checks.metaRan(clock(ranAt), themes.length)
          : vi.checks.metaRanProject(clock(ranAt), themes.length, scopeFrames.length)
        : vi.checks.metaNone;
  const spin =
    status === 'running-first' ? (frame ? vi.checks.running(scopeCode ?? '') : vi.checks.runningFirstProject) : status === 'running' ? (frame ? vi.checks.rerunning(scopeCode ?? '') : vi.checks.runningProject) : null;

  return (
    <div className="check" role="region" aria-label={vi.checks.panel} data-testid="check-panel" data-state={status} onKeyDown={onKeyDown}>
      <div className="check__head">
        <div className="check__top">
          <span className="check__scope">
            {frame ? (
              <>
                <span className="mono">{frame.code}</span>
                <span className="check__scope-name">{frame.title}</span>
              </>
            ) : (
              <span className="check__scope-name">{vi.checks.scopeProject(projectName)}</span>
            )}
          </span>
          <button type="button" className="btn btn--secondary btn--sm" disabled={busy} onClick={() => void rerun()}>
            <Icon name="refresh" />
            {vi.checks.rerun}
          </button>
        </div>
        <div className="check__meta mono">{meta}</div>
        {themes.length > 1 && (
          <div className="check__filters">
            <Segmented
              label={vi.checks.themeFilter}
              value={filter}
              options={['all', ...themes].map((name) => ({ value: name, label: name === 'all' ? vi.checks.themeAll : vi.checks.themeName(name) }))}
              onChange={setTheme}
            />
          </div>
        )}
      </div>
      {onlyBlock && (
        <div className="check__only" data-testid="check-only-block">
          <span>{vi.checks.blockOnly}</span>
          <button type="button" className="btn btn--secondary btn--sm" onClick={onShowAll}>{vi.checks.clearBlockOnly}</button>
        </div>
      )}
      {spin && (
        <div className="spin-line" role="status">
          <Icon name="clock" />
          {spin}
        </div>
      )}
      <div className={`check__body${status === 'running' ? ' is-stale' : ''}`} ref={body}>
        {failed && (
          <div className="errwrap">
            <div className="errblock" role="alert" data-testid="checker-error">
              <div className="errblock__head"><span className="icon-box"><Icon name="alert" /></span>{frame ? vi.checks.checkerFailed(target) : vi.checks.checkerFailedProject}</div>
              {errors.map(({ error, themes: names }) => (
                <p key={`${error.code}${error.message}`} className="errblock__text errblock__reason mono">
                  {errors.length > 1 ? vi.checks.checkerReasonTheme(names.map(vi.checks.themeName).join(', '), error.code, error.message) : vi.checks.checkerReason(error.code, error.message)}
                </p>
              ))}
              <Command text={frame ? vi.checks.checkerCommand(ref, frame.id) : vi.checks.checkerCommandProject(ref)} />
            </div>
            {ranAt && <div className="stale-note" style={{ paddingTop: 'var(--space-xs)' }}><Icon name="clock" size={12} />{vi.checks.staleNote(clock(ranAt))}</div>}
          </div>
        )}
        <div className={status === 'error' ? 'check__old is-stale' : undefined}>{content}</div>
      </div>
      <div className="panel__foot check__foot">
        <span className="kbd kbd--box">↑</span>
        <span className="kbd kbd--box">↓</span>
        <span className="kbd kbd--box">Enter</span>
        {vi.checks.keysHint}
      </div>
    </div>
  );
}
