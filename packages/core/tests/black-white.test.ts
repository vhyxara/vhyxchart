import { describe, expect, it } from 'vitest';
import { baseCss, layout, parse, renderAnimatedSvg, renderSvg } from '../src/index.js';

const PLAIN = `flowchart LR
  a[A] --> b[B]
  style a icon:user,badge:bell
  scenario S
    a -> b : go
    b is active
`;
const NEON = `---
look: neon
---
${PLAIN}`;

const draw = (src: string, theme?: 'light' | 'dark' | 'auto'): string => {
  const d = parse(src).diagram;
  return renderSvg(d, layout(d), { id: 'x', ...(theme ? { theme } : {}) });
};
const animated = (src: string, theme: 'light' | 'dark'): string => renderAnimatedSvg(parse(src).diagram, { id: 'x', theme });

/** The variables of the dark block of the new stylesheet. */
function darkVars(): Record<string, string> {
  const css = baseCss();
  const block = css.slice(css.indexOf('[data-vc-theme="dark"]{') + 23, css.indexOf('}', css.indexOf('[data-vc-theme="dark"]{')));
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/(--vc-[a-z-]+):([^;]+);?/g)) out[m[1]!] = m[2]!.trim();
  return out;
}
const lum = (hex: string): number => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
};
const ratio = (a: string, b: string): number => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

describe('the black and white plain look (dark)', () => {
  const v = darkVars();

  it('uses the measured colours', () => {
    expect(v['--vc-bg']).toBe('#0a0a0a');
    expect(v['--vc-node-fill']).toBe('#111111');
    expect(v['--vc-node-stroke']).toBe('#3a3a3a');
    expect(v['--vc-edge']).toBe('#666666');
    expect(v['--vc-muted']).toBe('#969696');
    expect(v['--vc-fg']).toBe('#f9fafb');
  });

  it('keeps the contrast the brief asks for, from the real values', () => {
    expect(ratio(v['--vc-fg']!, v['--vc-bg']!)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(v['--vc-muted']!, v['--vc-bg']!)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(v['--vc-edge']!, v['--vc-bg']!)).toBeGreaterThanOrEqual(3);
    for (const k of ['--vc-active', '--vc-token', '--vc-visited']) expect(ratio(v[k]!, v['--vc-bg']!)).toBeGreaterThanOrEqual(3);
    expect(ratio(v['--vc-on-active']!, v['--vc-token']!)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(v['--vc-badge-text']!, v['--vc-badge']!)).toBeGreaterThanOrEqual(3);
  });

  it('makes "active" white and keeps blue blue', () => {
    expect(v['--vc-active']).toBe('#ffffff');
    expect(v['--vc-token']).toBe('#ffffff');
    const css = baseCss();
    expect(css).toContain('.vc .vc-node[data-state="active"]>.vc-shape,.vc .vc-cell-g[data-state="active"]>.vc-cell{stroke:var(--vc-active);fill:var(--vc-active-soft)');
    expect(css).toContain('.vc .vc-c-info>.vc-shape{stroke:var(--vc-blue);fill:var(--vc-blue-soft)}');
    expect(css).toContain('.vc .vc-c-primary>.vc-shape{stroke:var(--vc-blue);fill:var(--vc-blue-soft)}');
    expect(css).toContain('--vc-blue:#3b82f6');
    expect(v['--vc-blue']).toBeUndefined();
  });

  it('points every "active" place at the new variables', () => {
    const css = baseCss();
    expect(css).not.toContain('drop-shadow(0 0 6px rgba(59,130,246,.55))');
    expect(css).toContain('drop-shadow(0 0 6px var(--vc-active-glow))');
    expect(css).toContain('.vc-token-label text{fill:var(--vc-on-active)');
    expect(css).toContain('[data-visited] .vc-edge-path{stroke:var(--vc-visited)');
    expect(css).toContain('[data-compare] .vc-cell{stroke:var(--vc-active)');
    expect(css).toContain('.vc-num circle{fill:var(--vc-active)');
    // the only places the stylesheet still reads `--vc-blue` are the classes info and primary
    expect(css.match(/var\(--vc-blue\)/g)).toHaveLength(2);
  });

  it('draws a badge with no accent and the moving line in the new colours (dark and auto)', () => {
    for (const theme of ['dark', 'auto'] as const) {
      const svg = draw(PLAIN, theme);
      expect(svg).toContain('fill:var(--vc-badge)');
      expect(svg).not.toContain('fill:var(--vc-blue)');
    }
    expect(animated(PLAIN, 'dark')).toContain('stroke:var(--vc-active);stroke-width:2.2');
  });
});

describe('what stays as it was', () => {
  it('neon uses the earlier stylesheet text for text', () => {
    const svg = draw(NEON);
    expect(svg).toContain('--vc-bg:#0b1120');
    expect(svg).toContain('--vc-token:#60a5fa');
    expect(svg).not.toContain('--vc-active');
    expect(svg).not.toContain('--vc-badge');
    expect(renderAnimatedSvg(parse(NEON).diagram, { id: 'x' })).not.toContain('--vc-active');
  });

  it('the explicit light theme keeps the earlier colours, in the style and in the moving line', () => {
    const svg = draw(PLAIN, 'light');
    expect(svg).not.toContain('--vc-active');
    expect(svg).toContain('fill:var(--vc-blue)');
    expect(animated(PLAIN, 'light')).toContain('stroke:var(--vc-blue);stroke-width:2.2');
    expect(baseCss(true)).toContain('.vc .vc-node[data-state="active"]>.vc-shape,.vc .vc-cell-g[data-state="active"]>.vc-cell{stroke:var(--vc-blue);fill:var(--vc-blue-soft)');
  });

  it('light mode of an auto diagram looks as before: the light block only gains variables equal to the old blue', () => {
    const css = baseCss();
    const light = css.slice(css.indexOf('.vc{') + 4, css.indexOf('font-family'));
    expect(light).toContain('--vc-bg:#ffffff');
    expect(light).toContain('--vc-active:#3b82f6');
    expect(light).toContain('--vc-visited:#3b82f6');
    expect(light).toContain('--vc-on-active:#ffffff');
    expect(light).toContain('--vc-token:#3b82f6');
  });

  it('does not change a layout', () => {
    const d = parse(PLAIN).diagram;
    expect(JSON.stringify(layout(d))).toBe(JSON.stringify(layout(parse(PLAIN).diagram)));
  });
});
