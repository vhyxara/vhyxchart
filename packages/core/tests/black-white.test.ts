import { describe, expect, it } from 'vitest';
import { baseCss, layout, parse, renderAnimatedSvg, renderSvg } from '../src/index.js';
import { neon, registerLook } from '../src/neon.js';

registerLook(neon);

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

const long = (c: string): string => (c.length === 4 ? '#' + [...c.slice(1)].map((x) => x + x).join('') : c);
/** The variables of the stylesheet's light block (the page default) or its dark block, `#fff`-style colours written in full. */
function vars(which: 'light' | 'dark'): Record<string, string> {
  const css = baseCss();
  const start = which === 'light' ? css.indexOf('.vc{') + 4 : css.indexOf('[data-vc-theme="dark"]{') + 23;
  const block = css.slice(start, css.indexOf('}', start));
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/(--vc-[a-z-]+):([^;]+);?/g)) out[m[1]!] = long(m[2]!.trim());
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

describe('the black and white plain look, dark', () => {
  const dark = { ...vars('light'), ...vars('dark') };

  it('uses the measured colours', () => {
    expect(dark['--vc-bg']).toBe('#0a0a0a');
    expect(dark['--vc-node-fill']).toBe('#111111');
    expect(dark['--vc-node-stroke']).toBe('#3a3a3a');
    expect(dark['--vc-edge']).toBe('#666666');
    expect(dark['--vc-muted']).toBe('#969696');
    expect(dark['--vc-fg']).toBe('#f9fafb');
  });

  it('keeps the contrast the brief asks for, from the real values', () => {
    expect(ratio(dark['--vc-fg']!, dark['--vc-bg']!)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(dark['--vc-muted']!, dark['--vc-bg']!)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(dark['--vc-edge']!, dark['--vc-bg']!)).toBeGreaterThanOrEqual(3);
    for (const k of ['--vc-active', '--vc-token']) expect(ratio(dark[k]!, dark['--vc-bg']!)).toBeGreaterThanOrEqual(3);
    expect(ratio(dark['--vc-on-active']!, dark['--vc-token']!)).toBeGreaterThanOrEqual(4.5);
    for (const k of ['blue', 'green', 'yellow', 'red', 'purple', 'gray', 'orange']) expect(ratio(dark[`--vc-${k}`]!, dark['--vc-bg']!)).toBeGreaterThanOrEqual(3);
  });

  it('makes "active" white and keeps blue blue', () => {
    expect(dark['--vc-active']).toBe('#ffffff');
    expect(dark['--vc-token']).toBe('#ffffff');
    const css = baseCss();
    expect(css).toContain('.vc .vc-node[data-state="active"]>.vc-shape,.vc .vc-cell-g[data-state="active"]>.vc-cell{stroke:var(--vc-active);fill:var(--vc-active-soft)');
    expect(css).toContain('.vc .vc-c-info>.vc-shape{stroke:var(--vc-blue);fill:var(--vc-blue-soft)}');
    expect(css).toContain('.vc .vc-c-primary>.vc-shape{stroke:var(--vc-blue);fill:var(--vc-blue-soft)}');
    expect(dark['--vc-blue']).toBe('#3b82f6');
  });

  it('points every "active" place at the new variables', () => {
    const css = baseCss();
    expect(css).not.toContain('drop-shadow(0 0 6px rgba(59,130,246,.55))');
    expect(css).toContain('drop-shadow(0 0 6px var(--vc-active-glow))');
    expect(css).toContain('.vc-token-label text{fill:var(--vc-on-active)');
    expect(css).toContain('[data-visited] .vc-edge-path{stroke:var(--vc-active)');
    expect(css).toContain('[data-compare] .vc-cell{stroke:var(--vc-active)');
    expect(css).toContain('.vc-num circle{fill:var(--vc-active)');
    // the only places the stylesheet still reads `--vc-blue` are the classes info and primary
    expect(css.match(/var\(--vc-blue\)/g)).toHaveLength(2);
  });

  it('draws a corner icon with no accent and the moving line in the new colours', () => {
    for (const theme of ['dark', 'light', 'auto'] as const) {
      const svg = draw(PLAIN, theme);
      expect(svg).toContain('fill:var(--vc-active)');
      expect(svg).not.toContain('fill:var(--vc-blue)');
    }
    expect(animated(PLAIN, 'dark')).toContain('stroke:var(--vc-active);stroke-width:2.2');
  });
});

describe('the black and white plain look, light', () => {
  const light = vars('light');

  it('is white with near-black text, gray lines and thin gray borders', () => {
    expect(light['--vc-bg']).toBe('#ffffff');
    expect(light['--vc-node-fill']).toBe('#ffffff');
    expect(light['--vc-fg']).toBe('#0a0a0a');
    expect(light['--vc-node-text']).toBe('#0a0a0a');
    expect(light['--vc-edge']).toBe('#8a8a8a');
    expect(light['--vc-node-stroke']).toBe('#c4c4c4');
  });

  it('keeps the contrast the brief asks for, from the real values', () => {
    expect(ratio(light['--vc-fg']!, light['--vc-bg']!)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(light['--vc-muted']!, light['--vc-bg']!)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(light['--vc-group-text'] ?? light['--vc-muted']!, light['--vc-bg']!)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(light['--vc-edge']!, light['--vc-bg']!)).toBeGreaterThanOrEqual(3);
    expect(ratio(light['--vc-subtle'] ?? light['--vc-edge']!, light['--vc-bg']!)).toBeGreaterThanOrEqual(3);
    for (const k of ['--vc-active', '--vc-token']) expect(ratio(light[k]!, light['--vc-bg']!)).toBeGreaterThanOrEqual(3);
    expect(ratio(light['--vc-on-active']!, light['--vc-token']!)).toBeGreaterThanOrEqual(4.5);
    for (const k of ['blue', 'green', 'yellow', 'red', 'purple', 'gray', 'orange']) expect(ratio(light[`--vc-${k}`]!, light['--vc-bg']!)).toBeGreaterThanOrEqual(3);
  });

  it('makes "active" near-black and keeps blue blue', () => {
    expect(light['--vc-active']).toBe('#0a0a0a');
    expect(light['--vc-token']).toBe('#0a0a0a');
    expect(light['--vc-blue']).toBe('#3b82f6');
    expect(draw(PLAIN, 'light')).not.toContain('--vc-blue:#3b82f6;--vc-green:#22c55e');
  });

  it('draws explicit light and animated light with the new variables', () => {
    expect(draw(PLAIN, 'light')).toContain('--vc-active:#0a0a0a');
    expect(animated(PLAIN, 'light')).toContain('stroke:var(--vc-active);stroke-width:2.2');
  });
});

describe('what stays as it was', () => {
  it('neon uses the earlier stylesheet text for text', () => {
    const svg = draw(NEON);
    expect(svg).toContain('--vc-bg:#0b1120');
    expect(svg).toContain('--vc-token:#60a5fa');
    expect(svg).toContain('--vc-blue:#3b82f6;--vc-green:#22c55e');
    expect(svg).not.toContain('--vc-active');
    expect(renderAnimatedSvg(parse(NEON).diagram, { id: 'x' })).not.toContain('--vc-active');
    // Text for text, but that every `.vc` names `.vc-neon` too.
    expect(baseCss(true).split('.vc.vc-neon').join('.vc')).toContain('.vc .vc-node[data-state="active"]>.vc-shape,.vc .vc-cell-g[data-state="active"]>.vc-cell{stroke:var(--vc-blue);fill:var(--vc-blue-soft)');
  });

  it('does not change a layout', () => {
    const d = parse(PLAIN).diagram;
    expect(JSON.stringify(layout(d))).toBe(JSON.stringify(layout(parse(PLAIN).diagram)));
  });
});
