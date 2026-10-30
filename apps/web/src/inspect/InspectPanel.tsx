import { useState, type ReactNode } from 'react';
import type { NodeInfo } from '@studio/contract/runtime-messages';
import { vi } from '../i18n/vi.js';
import { Icon } from '../shell/Icon.js';
import { formatRatio, parseHex, THRESHOLDS, wcagLevels, type Contrast } from './contrast.js';
import { CopyValue } from './CopyValue.js';
import { describeNode, type ColorValue, type NodeView } from './describe-node.js';
import type { InspectStore } from './inspect-store.js';
import { useContrast } from './useContrast.js';
import { useInspectState } from './useInspect.js';

/** Nơi lấy ảnh chụp 2x của frame, đúng phiên bản và theme đang xem; `retry` đổi khi có ảnh mới. */
export interface ContrastSource {
  url: string;
  retry: number;
}

interface InspectPanelProps {
  store: InspectStore;
  appTheme: string;
  contrastSource: (frame: string) => ContrastSource | null;
}

function Group({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <section className="igrp">
      <button type="button" className="igrp__head" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <Icon name="chev" className="igrp__chev" />
        <span className="igrp__title">{title}</span>
        {note && <span className="igrp__note">{note}</span>}
      </button>
      {open && <div className="igrp__body">{children}</div>}
    </section>
  );
}

const Prop = ({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) => (
  <div className={`prop${wide ? ' prop--wide' : ''}`}>
    <span className="prop__label">{label}</span>
    <span className="prop__value">{children}</span>
  </div>
);

const None = ({ text = vi.inspect.none }: { text?: string }) => <span className="prop__none">{text}</span>;

function ColorRow({ label, color, extra }: { label: string; color: ColorValue; extra?: ReactNode }) {
  return (
    <>
      <Prop label={label}>
        <CopyValue mono value={color.hex} swatch={color.hex} />
        {extra}
      </Prop>
      <Prop label={vi.inspect.token}>
        {color.token ? (
          <CopyValue mono value={color.token} />
        ) : (
          <span className="nontoken"><Icon name="warn" size={12} />{vi.inspect.notToken}</span>
        )}
      </Prop>
    </>
  );
}

const Level = ({ name, threshold, pass }: { name: string; threshold: number; pass: boolean }) => (
  <span className="pv" role="group" aria-label={vi.inspect.level(name, `${threshold}:1`, pass)}>
    <span className="ival__key" style={{ ['--k' as string]: '28px' }}>{name}</span>
    <span className={`level ${pass ? 'level--pass' : 'level--fail'}`}>
      <Icon name={pass ? 'check' : 'x'} size={12} />
      {pass ? vi.inspect.pass : vi.inspect.fail}
    </span>
  </span>
);

function ContrastBody({ contrast, textColor }: { contrast: Contrast; textColor: string }) {
  if (contrast.status === 'pending') return <p className="panel__hint contrast__note" role="status">{vi.inspect.contrastPending}</p>;
  if (contrast.status === 'no-background') return <p className="panel__hint contrast__note">{vi.inspect.contrastNoBackground}</p>;
  const ratio = formatRatio(contrast.ratio);
  const levels = wcagLevels(contrast.ratio);
  return (
    <>
      <div className="contrast">
        <span className="contrast__sample" style={{ ['--sample-bg' as string]: contrast.background, ['--sample-fg' as string]: textColor }} aria-hidden="true">Aa</span>
        <CopyValue label={vi.inspect.ratio} labelWidth={32} value={ratio} />
      </div>
      {(['normal', 'large'] as const).map((size) => (
        <div key={size}>
          <div className="prop__label contrast__size">{size === 'normal' ? vi.inspect.normalText : vi.inspect.largeText}</div>
          <div className="pgrid">
            <Level name="AA" threshold={THRESHOLDS[size].AA} pass={levels[size].AA} />
            <Level name="AAA" threshold={THRESHOLDS[size].AAA} pass={levels[size].AAA} />
          </div>
        </div>
      ))}
    </>
  );
}

function ContrastGroup({ frame, info, view, appTheme, source }: { frame: string; info: NodeInfo; view: NodeView; appTheme: string; source: (frame: string) => ContrastSource | null }) {
  const text = view.text;
  const from = source(frame);
  const contrast = useContrast(from?.url ?? null, info.rect, text?.colorHex, from?.retry ?? 0);
  if (!text?.colorHex || !parseHex(text.colorHex)) return null;
  const themeName = appTheme === 'light' ? vi.inspect.themeLight : appTheme === 'dark' ? vi.inspect.themeDark : appTheme;
  return (
    <Group title={vi.inspect.contrast} note={vi.inspect.contrastNote(themeName)}>
      <ContrastBody contrast={contrast} textColor={text.colorHex} />
    </Group>
  );
}

function LayoutGroup({ view }: { view: NodeView }) {
  const { layout } = view;
  const sides = [
    ['top', vi.inspect.sideTop],
    ['left', vi.inspect.sideLeft],
    ['right', vi.inspect.sideRight],
    ['bottom', vi.inspect.sideBottom],
  ] as const;
  return (
    <Group title={vi.inspect.layout}>
      <div className="pgrid">
        <CopyValue label={vi.inspect.width} labelWidth={28} value={layout.width} />
        <CopyValue label={vi.inspect.height} labelWidth={28} value={layout.height} />
      </div>
      <div className="pgrid">
        <CopyValue label={vi.inspect.x} labelWidth={28} value={layout.x} />
        <CopyValue label={vi.inspect.y} labelWidth={28} value={layout.y} />
      </div>
      <div className="pad-row">
        <span className="prop__label">{vi.inspect.padding}</span>
        <div className="pad-box" role="group" aria-label={vi.inspect.paddingGroup}>
          {sides.map(([side, name]) => (
            <CopyValue key={side} value={layout.padding[side]} className={`pad-${side}`} ariaLabel={vi.inspect.paddingSide(name, layout.padding[side])} />
          ))}
          <span className="pad-core" aria-hidden="true" />
        </div>
      </div>
      <div className="pgrid">
        {layout.gap !== undefined ? <CopyValue label={vi.inspect.gap} labelWidth={28} value={layout.gap} /> : <span className="pv"><span className="ival__key" style={{ ['--k' as string]: '28px' }}>{vi.inspect.gap}</span><None /></span>}
        {layout.flex ? (
          <CopyValue label={vi.inspect.flex} labelWidth={28} value={layout.flex.direction} />
        ) : (
          <span className="pv"><span className="ival__key" style={{ ['--k' as string]: '28px' }}>{vi.inspect.flex}</span><None text={vi.inspect.notFlex} /></span>
        )}
      </div>
      {layout.flex && <Prop label={vi.inspect.align}><CopyValue value={layout.flex.align} /></Prop>}
    </Group>
  );
}

function StyleGroup({ view }: { view: NodeView }) {
  const { fill, border, radius, shadow } = view.style;
  return (
    <Group title={vi.inspect.style}>
      {fill ? <ColorRow label={vi.inspect.fill} color={fill} /> : <Prop label={vi.inspect.fill}><None /></Prop>}
      {border ? <ColorRow label={vi.inspect.border} color={border.color} extra={<CopyValue mono value={border.width} />} /> : <Prop label={vi.inspect.border}><None /></Prop>}
      <div className="pgrid">
        {radius !== undefined ? <CopyValue label={vi.inspect.radius} labelWidth={44} value={radius} /> : <span className="pv"><span className="ival__key" style={{ ['--k' as string]: '44px' }}>{vi.inspect.radius}</span><None /></span>}
        {shadow !== undefined ? <CopyValue label={vi.inspect.shadow} labelWidth={44} value={shadow} /> : <span className="pv"><span className="ival__key" style={{ ['--k' as string]: '44px' }}>{vi.inspect.shadow}</span><None /></span>}
      </div>
    </Group>
  );
}

function TextGroup({ view }: { view: NodeView }) {
  const text = view.text;
  if (!text) return null;
  return (
    <Group title={vi.inspect.text}>
      <div className="pgrid">
        <CopyValue label={vi.inspect.font} labelWidth={56} value={text.font} />
        <CopyValue label={vi.inspect.size} labelWidth={64} value={text.size} />
      </div>
      <div className="pgrid">
        <CopyValue label={vi.inspect.weight} labelWidth={56} value={text.weight} />
        <CopyValue label={vi.inspect.lineHeight} labelWidth={64} value={text.lineHeight} />
      </div>
      <div className="pgrid">
        <CopyValue label={vi.inspect.letterSpacing} labelWidth={56} value={text.letterSpacing} />
      </div>
      {text.color && <ColorRow label={vi.inspect.textColor} color={text.color} />}
    </Group>
  );
}

function ContractGroup({ view }: { view: NodeView }) {
  return (
    <Group title={vi.inspect.contract}>
      <Prop wide label="data-node"><CopyValue mono value={view.node} /></Prop>
      <Prop wide label="data-role">{view.role ? <CopyValue mono value={view.role} /> : <None />}</Prop>
      <Prop wide label="data-nav">{view.nav ? <CopyValue mono value={view.nav} /> : <None />}</Prop>
    </Group>
  );
}

function Empty() {
  return (
    <div className="insp-empty">
      <p className="insp-empty__text">{vi.inspect.empty}</p>
      <ul className="keylist">
        <li><span className="kbd kbd--box">I</span>{vi.inspect.keyMode}</li>
        <li><span className="kbd kbd--box">⌥</span>{vi.inspect.keyMeasure}</li>
        <li><span className="kbd kbd--box">↑ ↓</span>{vi.inspect.keyRelative}</li>
        <li><span className="kbd kbd--box">Esc</span>{vi.inspect.keyClear}</li>
      </ul>
    </div>
  );
}

/** Nội dung tab Inspect của panel phải: thuộc tính của phần tử `data-node` đang chọn, hoặc trạng thái rỗng. */
export function InspectPanel({ store, appTheme, contrastSource }: InspectPanelProps) {
  const { selected } = useInspectState(store);
  if (!selected) return <Empty />;
  const view = describeNode(selected.info);
  return (
    <div role="group" aria-label={`${vi.inspect.panel} ${view.node}`} data-testid="inspect-panel">
      <div className="insp-head">
        <div className="insp-head__node">
          <CopyValue mono tipBelow value={view.node} />
          <span className="insp-keys"><span className="kbd kbd--box">↑</span>{vi.inspect.keysParent}<span className="kbd kbd--box">↓</span>{vi.inspect.keysChild}</span>
        </div>
      </div>
      <LayoutGroup view={view} />
      <StyleGroup view={view} />
      <TextGroup view={view} />
      <ContrastGroup frame={selected.frame} info={selected.info} view={view} appTheme={appTheme} source={contrastSource} />
      <ContractGroup view={view} />
    </div>
  );
}
