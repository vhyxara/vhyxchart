/** Colours of plain diagrams: calm notes, the dark done and failed, and the messages of a sequence story. */
import { describe, expect, it } from 'vitest';
import { baseCss, compileTimeline, frameAt, layout, parse, renderAnimatedSvg, renderSvg, type Timeline } from '../src/index.js';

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

const SEQUENCE = `sequenceDiagram
  A->>B: one
  B-->>A: two
  par left
    A-xB: three
    B->>A: four
  and right
    A-)B: five
  end
  B->>A: six
`;
const seq = parse(SEQUENCE).diagram;
const timeline: Timeline = compileTimeline(seq, 0);
/** Each message at a moment: pending, current (sending or sent) or earlier. */
const at = (time: number): string => {
  const frame = frameAt(timeline, time);
  return seq.kind === 'sequence' ? seq.messages.map((_, i) => (frame.messages[i] === undefined ? '-' : frame.earlier?.[i] ? 'e' : 'C')).join('') : '';
};
const groups = (svg: string): string[] => [...svg.matchAll(/<g class="vc-msg" [^>]*>/g)].map((m) => m[0]);

describe('the messages of a sequence story', () => {
  const [one, two, par, six] = timeline.steps;

  it('keep every started message of the latest step current, until the next step starts', () => {
    expect(timeline.steps).toHaveLength(4);
    expect(at(one!.end)).toBe('C-----');
    expect(at(two!.start + 1)).toBe('eC----');
    expect(at(two!.end)).toBe('eC----');
    // A par block is one step: both branches start, the second message of the first branch later.
    expect(at(par!.start + 1)).toBe('eeC-C-');
    expect(at(par!.end)).toBe('eeCCC-');
    expect(at(six!.end)).toBe('eeeeeC');
    expect(at(timeline.duration)).toBe('eeeeeC');
  });

  it('say a par inside a par is a step of its own', () => {
    const nested = parse('sequenceDiagram\n  par a\n    A->>B: one\n    par b\n      B->>A: two\n    and c\n      A->>B: three\n    end\n  and d\n    B->>A: four\n  end').diagram;
    const steps = compileTimeline(nested, 0).steps.map((s) => s.label);
    expect(steps).toEqual(['A → B: one · B → A: four', 'B → A: two · A → B: three']);
  });

  it('draw earlier lines and their heads grey, for every kind of head', () => {
    const l = layout(seq);
    const svg = renderSvg(seq, l, { id: 'x', theme: 'dark', frame: frameAt(timeline, timeline.duration) });
    expect(groups(svg).map((g) => g.includes('data-past'))).toEqual([true, true, true, true, true, false]);
    expect([...svg.matchAll(/marker-end="url\(#(x-[a-z-]+)\)"/g)].map((m) => m[1])).toEqual(['x-msg-g', 'x-msg-g', 'x-msg-cross-g', 'x-msg-g', 'x-msg-async-g', 'x-msg']);
    for (const head of ['msg-g', 'msg-open-g', 'msg-cross-g', 'msg-async-g']) expect(svg).toMatch(new RegExp(`<marker id="x-${head}"[^>]*><path class="vc-msg-marker(-open)? vc-past"`));
    expect(baseCss()).toContain('.vc .vc-msg-marker.vc-past{fill:var(--vc-muted)}.vc .vc-msg-marker-open.vc-past{stroke:var(--vc-muted)}');
    expect(baseCss()).toContain('.vc .vc-msg[data-state="pending"]{opacity:.3}');
    expect(baseCss(true)).not.toContain('vc-past');
  });

  it('leave a drawing without a story moment as it was: no grey, and no heads for it', () => {
    const svg = renderSvg(seq, layout(seq), { id: 'x' }).replace(/<style>.*?<\/style>/s, '');
    expect(svg).not.toMatch(/data-past|vc-past|-g\)|-g"/);
  });

  it('turn grey in the animated drawing when the next step starts, the last step never', () => {
    const svg = renderAnimatedSvg(seq, { id: 'x' });
    const copies = [...svg.matchAll(/<path class="vc-msg-path vc-past" [^>]*marker-end="url\(#x-msg(?:-open|-cross|-async)?-g\)" opacity="0"><animate attributeName="opacity" calcMode="discrete" keyTimes="0;([\d.]+)" values="0;1"/g)];
    expect(copies).toHaveLength(5);
    const total = timeline.duration + 1600;
    expect(copies.map((m) => Number(m[1]))).toEqual([1, 2, 3, 3, 3].map((step) => Math.round((timeline.steps[step]!.start / total) * 10000) / 10000));
  });
});

