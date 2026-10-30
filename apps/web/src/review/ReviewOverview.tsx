import { useMemo } from 'react';
import type { ProjectFinding, ReviewRoundSummary } from '@studio/contract';
import type { FrameInfo } from '../canvas/frame-info.js';
import { vi } from '../i18n/vi.js';
import { Icon } from '../shell/Icon.js';
import { CommandLine, LowMark, SevCounts, frameName } from './parts.js';
import { PASS_SCORE, formatAverage, formatDate, summarizeRound } from './summary.js';
import { useProjectWideChecks } from './useReviews.js';

const XF_RULES = Object.keys(vi.review.xfRules) as Array<keyof typeof vi.review.xfRules>;
const XF_SEVERITY = {
  block: { icon: 'octagon', className: 'sev--blocker' },
  should: { icon: 'warn', className: 'sev--should' },
  hint: { icon: 'info', className: 'sev--polish' },
} as const;
const SEVERITY_ORDER: ProjectFinding['severity'][] = ['block', 'should', 'hint'];

interface ReviewOverviewProps {
  workspace: string;
  project: string;
  round: ReviewRoundSummary;
  frames: ReadonlyMap<string, FrameInfo>;
  /** Bấm một màn REVISE: mở page của vòng và chọn màn đó. */
  onOpenFrame: (id: string) => void;
}

/** Trang tổng quan vòng: số PASS/REVISE/chưa chấm, điểm trung bình từng tiêu chí, quy tắc chung, kiểm xuyên màn và màn REVISE. */
export function ReviewOverview({ workspace, project, round, frames, onOpenFrame }: ReviewOverviewProps) {
  const summary = useMemo(() => summarizeRound(round), [round]);
  const xf = useProjectWideChecks(workspace, project);

  return (
    <main className="canvas review-overview" aria-label={vi.review.overviewAria(round.round)}>
      <div className="ovp">
        <header className="ov__head">
          <h1 className="text-title">{vi.review.roundName(round.round)}</h1>
          <span className="chip"><Icon name={round.status === 'open' ? 'dot' : 'check'} />{round.status === 'open' ? vi.review.roundOpen : vi.review.roundClosed}</span>
          <span className="ov__meta">{vi.review.roundMeta(formatDate(round.startedAt), summary.total)}</span>
        </header>

        <section className="stats" aria-label={vi.review.resultsAria(round.round)}>
          <div className="stat stat--pass" data-stat="pass"><span className="stat__label"><Icon name="ok" />{vi.review.verdict.PASS}</span><span className="stat__val">{summary.pass}</span></div>
          <div className="stat stat--revise" data-stat="revise"><span className="stat__label"><Icon name="rotate" />{vi.review.verdict.REVISE}</span><span className="stat__val">{summary.revise}</span></div>
          <div className="stat" data-stat="unscored"><span className="stat__label"><Icon name="dashed" />{vi.review.unscored}</span><span className="stat__val">{summary.unscored}</span></div>
          <div className="stat stat--wide" data-stat="open">
            <span className="stat__label">{vi.review.openFixes}</span>
            <span className="stat__row"><span className="stat__val">{summary.open.total}</span><SevCounts counts={summary.open} withLabel /></span>
          </div>
        </section>

        <div className="ov__grid">
          <section className="ov-sec" aria-labelledby="ov-avg">
            <h2 className="ov-sec__title" id="ov-avg">{vi.review.averages}</h2>
            <ul className="bars">
              <li className="bar" aria-hidden="true"><span /><span className="bar__legend"><span>{vi.review.thresholdLegend}</span></span><span /></li>
              {summary.averages.map(({ criterion, value }) => {
                const low = value !== null && value < PASS_SCORE;
                return (
                  <li key={criterion} className={`bar${low ? ' bar--low' : ''}`} data-criterion={criterion}>
                    <span>{vi.review.criteria[criterion].label}</span>
                    <span className="bar__track"><span className="bar__fill" style={{ ['--v' as string]: value ?? 0 }} /><span className="bar__mark" /></span>
                    <span className="bar__val">{low && <LowMark />}{value === null ? vi.checks.noValue : formatAverage(value)}</span>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="ov-sec" aria-labelledby="ov-rules">
            <h2 className="ov-sec__title" id="ov-rules">{vi.review.rules} <span className="mono">{round.rules.length}</span></h2>
            {round.rules.length === 0 ? (
              <p className="ov-sec__note">{vi.review.noRules}</p>
            ) : (
              <ul className="rules">
                {round.rules.map((rule) => (
                  <li key={rule.id}><span className="mono">{rule.id}</span><span>{rule.text}<span className="rules__scope">{vi.review.ruleScope(rule.scope)}</span></span></li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="ov__grid">
          <section className="ov-sec" aria-labelledby="ov-xf" aria-busy={xf.state === 'loading' || undefined}>
            <h2 className="ov-sec__title" id="ov-xf">{vi.review.xf}</h2>
            {xf.state === 'loading' && <p className="ov-sec__note">{vi.review.xfRunning}</p>}
            {xf.state === 'error' && <p className="ov-sec__note" role="alert">{vi.review.xfFailed}</p>}
            {xf.state === 'ready' && (
              <div>
                {XF_RULES.map((rule) => {
                  const findings = xf.data.findings.filter((finding) => finding.rule === rule);
                  const worst = SEVERITY_ORDER.find((severity) => findings.some((finding) => finding.severity === severity));
                  return (
                    <div key={rule} className="xf" data-xf={rule}>
                      {worst ? (
                        <span role="img" aria-label={vi.checks.severity[worst]} className={`sev ${XF_SEVERITY[worst].className}`}><Icon name={XF_SEVERITY[worst].icon} /></span>
                      ) : (
                        <span role="img" aria-label={vi.review.xfClean} className="xf__ok"><Icon name="ok" /></span>
                      )}
                      <span className="mono">{rule}</span>
                      <span className="xf__desc">
                        <span>{vi.review.xfRules[rule]}</span>
                        {findings.map((finding, index) => (
                          <span key={index} className="xf__sub" title={finding.message}>{vi.review.xfFinding(vi.checks.severity[finding.severity], finding.node, [...finding.frames].sort().join(', '))}</span>
                        ))}
                      </span>
                      <span className="mono xf__n">{findings.length}</span>
                    </div>
                  );
                })}
              </div>
            )}
            <CommandLine text={vi.review.xfCommand(`${workspace}/${project}`)} />
          </section>

          <section className="ov-sec" aria-labelledby="ov-revise">
            <h2 className="ov-sec__title" id="ov-revise">{vi.review.reviseList} <span className="mono">{summary.revised.length}</span></h2>
            {summary.revised.length === 0 ? (
              <p className="ov-sec__note">{vi.review.noRevise}</p>
            ) : (
              <div>
                {summary.revised.map((item) => (
                  <button key={item.frame} type="button" className="lrow lrow--tall" onClick={() => onOpenFrame(item.frame)}>
                    <span className="lrow__main">
                      <span className="lrow__name">{frameName(item.frame, frames.get(item.frame))}</span>
                      <span className="lrow__meta">{vi.review.lowest(item.lowest.score, vi.review.criteria[item.lowest.criterion].label)} · {vi.review.openCount} <span className="n">{item.open}</span></span>
                    </span>
                    <Icon name="chev-r" className="lrow__chev" />
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
