/** Colours of plain diagrams: calm notes, the dark done and failed, and the messages of a sequence story. */
import { describe, expect, it } from 'vitest';
import { baseCss } from '../src/index.js';

/** The variables of the plain stylesheet's light block (the page default) or its dark block, and of neon's two. */
const vars = (which: 'light' | 'dark', neon = false): Record<string, string> => {
  const css = baseCss(neon);
  const lead = which === 'light' ? `.vc${neon ? '.vc-neon' : ''}{` : `.vc${neon ? '.vc-neon' : ':where(:not(.vc-neon))'}[data-vc-theme="dark"]{`;
  const start = css.indexOf(lead) + lead.length;
  expect(start).toBeGreaterThanOrEqual(lead.length);
  return Object.fromEntries([...css.slice(start, css.indexOf('}', start)).matchAll(/(--vc-[a-z-]+):([^;]+)/g)].map((m) => [m[1]!, m[2]!.trim()]));
};

describe('notes in plain diagrams', () => {
  it('are neutral, dark and light', () => {
    expect(vars('dark')).toMatchObject({ '--vc-note-fill': '#141414', '--vc-note-stroke': '#3a3a3a', '--vc-note-text': '#ededed' });
    expect(vars('light')).toMatchObject({ '--vc-note-fill': '#fafafa', '--vc-note-stroke': '#c4c4c4', '--vc-note-text': '#0a0a0a' });
  });

  it('stay as they were for neon', () => {
    expect(vars('dark', true)).toMatchObject({ '--vc-note-fill': '#422006', '--vc-note-stroke': '#eab308', '--vc-note-text': '#fef9c3' });
  });
});

describe('done and failed', () => {
  it('are the softer green and red in plain dark, and the failed glow follows', () => {
    expect(vars('dark')).toMatchObject({ '--vc-green': '#3ecf8e', '--vc-red': '#f87171', '--vc-green-soft': 'rgba(62,207,142,.2)', '--vc-red-soft': 'rgba(248,113,113,.22)', '--vc-red-glow': 'rgba(248,113,113,.5)' });
    expect(baseCss()).toContain('.vc .vc-node[data-state="error"]>.vc-shape{filter:drop-shadow(0 0 6px var(--vc-red-glow))}');
  });

  it('never reach a neon drawing from a plain one beside it', () => {
    // Neon's own sheet does not set its green and red again for dark, so the plain dark rule must not match it.
    expect(baseCss()).toContain('.vc:where(:not(.vc-neon))[data-vc-theme="dark"]{');
    expect(baseCss(true)).not.toContain(':where');
  });

  it('stay as they were in light, and for neon', () => {
    expect(vars('light')).toMatchObject({ '--vc-green': '#16a34a', '--vc-red': '#ef4444', '--vc-green-soft': 'rgba(34,197,94,.14)', '--vc-red-soft': 'rgba(239,68,68,.14)', '--vc-red-glow': 'rgba(239,68,68,.5)' });
    expect(vars('dark', true)).toMatchObject({ '--vc-green-soft': 'rgba(34,197,94,.2)', '--vc-red-soft': 'rgba(239,68,68,.22)' });
    expect(baseCss(true)).toContain('drop-shadow(0 0 6px rgba(239,68,68,.5))');
    expect(baseCss(true)).not.toContain('--vc-red-glow');
  });
});
