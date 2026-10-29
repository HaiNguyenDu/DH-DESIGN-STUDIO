import { vi } from '../i18n/vi.js';
import tokens from '../styles/studio-tokens.json' with { type: 'json' };
import { useStudioTheme } from '../theme/StudioThemeProvider.js';
import { Icon } from '../shell/Icon.js';
import { ThemeMenu } from '../shell/ThemeMenu.js';

type Named<T> = Record<string, { $value: T }>;

/** Trang mẫu token của Studio (`/__tokens`): mỗi token hiện tên biến CSS, giá trị của theme đang xem và một mẫu trực quan. */
export function TokensPage() {
  const { theme } = useStudioTheme();
  const t = tokens as unknown as {
    color: Named<{ light: string; dark: string }>;
    typography: Named<{ fontSize: string; lineHeight: string; fontWeight: number }>;
    spacing: Named<string>;
    radius: Named<string>;
    shadow: Named<string>;
    motion: { duration: Named<string>; easing: Named<number[]> };
  };
  return (
    <div className="tokens-page" data-testid="tokens-page">
      <header className="topbar">
        <div className="topbar__brand text-subhead">{vi.tokens.title}</div>
        <span className="topbar__spacer" />
        <span className="mono">{theme}</span>
        <ThemeMenu />
      </header>
      <main className="tokens-body">
        <section aria-label={vi.tokens.colors}>
          <h2 className="text-heading">{vi.tokens.colors}</h2>
          <div className="tokens-grid">
            {Object.entries(t.color).map(([name, token]) => (
              <div className="tokens-swatch" key={name} data-token={`--color-${name}`}>
                <span className="tokens-chip" style={{ background: `var(--color-${name})` }} />
                <span className="mono">--color-{name}</span>
                <span className="mono fg-secondary">{token.$value[theme]}</span>
              </div>
            ))}
          </div>
        </section>
        <section aria-label={vi.tokens.typography}>
          <h2 className="text-heading">{vi.tokens.typography}</h2>
          {Object.entries(t.typography).map(([name, token]) => (
            <p key={name} className={`text-${name}`} data-token={`--text-${name}-size`}>
              {name} · {token.$value.fontSize}/{token.$value.lineHeight}/{token.$value.fontWeight} · {vi.tokens.sampleText}
            </p>
          ))}
        </section>
        <section aria-label={vi.tokens.spacingAndRadius}>
          <h2 className="text-heading">{vi.tokens.spacing}</h2>
          <div className="tokens-row">
            {Object.entries(t.spacing).filter(([, token]) => Number.parseInt(token.$value, 10) <= 48).map(([name, token]) => (
              <div key={name} className="tokens-space" data-token={`--space-${name}`}>
                <span style={{ width: `var(--space-${name})`, height: 12, background: 'var(--color-accent)' }} />
                <span className="mono">{name} {token.$value}</span>
              </div>
            ))}
          </div>
          <h2 className="text-heading">{vi.tokens.radius}</h2>
          <div className="tokens-row">
            {Object.entries(t.radius).map(([name, token]) => (
              <div key={name} className="tokens-radius" data-token={`--radius-${name}`}>
                <span style={{ borderRadius: `var(--radius-${name})` }} />
                <span className="mono">{name} {token.$value}</span>
              </div>
            ))}
          </div>
        </section>
        <section aria-label={vi.tokens.shadow}>
          <h2 className="text-heading">{vi.tokens.shadow}</h2>
          <div className="tokens-row">
            {Object.keys(t.shadow).map((name) => (
              <div key={name} className="tokens-shadow" style={{ boxShadow: `var(--shadow-${name})` }} data-token={`--shadow-${name}`}>
                <span className="mono">{name}</span>
              </div>
            ))}
          </div>
        </section>
        <section aria-label={vi.tokens.motion}>
          <h2 className="text-heading">{vi.tokens.motion}</h2>
          <table className="tokens-motion">
            <tbody>
              {Object.entries(t.motion.duration).map(([name, token]) => (
                <tr key={name} data-token={`--dur-${name}`}><td className="mono">--dur-{name}</td><td className="mono">{token.$value}</td></tr>
              ))}
              {Object.entries(t.motion.easing).map(([name, token]) => (
                <tr key={name} data-token={`--ease-${name}`}><td className="mono">--ease-{name}</td><td className="mono">cubic-bezier({token.$value.join(', ')})</td></tr>
              ))}
            </tbody>
          </table>
          <p className="fg-secondary"><Icon name="info" /> {vi.tokens.reducedMotionNote}</p>
        </section>
      </main>
    </div>
  );
}
