/** Colours of plain diagrams: calm notes, the dark done and failed, and the messages of a sequence story. */
import { describe, expect, it } from 'vitest';
import { baseCss } from '../src/index.js';

/** The variables of the plain stylesheet's light block (the page default) or its dark block, and of neon's two. */
const vars = (which: 'light' | 'dark', neon = false): Record<string, string> => {
  const css = baseCss(neon);
  const lead = which === 'light' ? `.vc${neon ? '.vc-neon' : ''}{` : `.vc${neon ? '.vc-neon' : ''}[data-vc-theme="dark"]{`;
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
