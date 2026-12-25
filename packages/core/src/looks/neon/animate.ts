/**
 * The animated export of `look: neon`. Every glow value is read from `frameAt`
 * at the moments where it changes, through the same functions the player uses,
 * and written as SMIL key frames.
 */
import type { Diagram } from '../../model.js';
import type { FlowLayout } from '../../layout/types.js';
import { easeInOut, frameAt, GLOW, type Frame, type Timeline } from '../../timeline/index.js';
import { neonSpace } from './layout.js';
import { neonEdgeColor, neonEdgeLevel, neonNodeLevel, neonToken, type GlowChannel } from './render.js';
import { emptyFrame, renderDynamic, type RenderHooks } from '../../render/svg.js';

/** Time just after a moment, where a value that jumps has its new value. */
const AFTER = 0.01;
/** Pieces of a curve (pulse, token) between which values are joined by straight lines. */
const PULSE_STEPS = 8;
const TOKEN_STEPS = 40;

/** Key times keep enough digits to separate a jump from the moment before it. */
const k8 = (x: number): string => String(Math.round(x * 1e8) / 1e8);
const n3 = (x: number): string => String(Math.round(x * 1000) / 1000);

export interface Clock {
  /** Length of one loop in ms, including the pause at the end. */
  total: number;
  loop: boolean;
}

const timing = (c: Clock): string => `dur="${n3(c.total / 1000)}s" repeatCount="${c.loop ? 'indefinite' : '1'}" fill="freeze"`;

/** The moments between which every glow changes along a straight line. */
function moments(tl: Timeline): number[] {
  const speed = tl.speed ?? 1;
  const times = new Set<number>([0, tl.duration]);
  const add = (t: number): void => {
    if (t >= 0 && t <= tl.duration) {
      times.add(t);
      if (t + AFTER <= tl.duration) times.add(t + AFTER);
    }
  };
  for (const a of tl.actions) {
    add(a.start);
    add(a.end);
    if (a.action.kind === 'travel') {
      add(a.start + GLOW.edgeRise / speed);
      add(a.end + GLOW.edgeFall / speed);
    }
    if (a.action.kind === 'pulse') for (let i = 1; i < PULSE_STEPS; i++) add(a.start + ((a.end - a.start) * i) / PULSE_STEPS);
    if (a.action.kind === 'note') add(a.start + 250);
  }
  return [...times].sort((a, b) => a - b);
}

/**
 * An opacity animation through `values` at `times`, holding the last value.
 * Returns '' when the value never leaves `rest`.
 */
function opacity(clock: Clock, times: readonly number[], values: readonly string[], rest: string): string {
  if (values.every((v) => v === rest)) return '';
  const keys: string[] = [];
  const out: string[] = [];
  values.forEach((v, i) => {
    // Points inside a flat run add nothing.
    if (i > 0 && i + 1 < values.length && v === values[i - 1] && v === values[i + 1]) return;
    keys.push(k8(Math.min(1, (times[i] as number) / clock.total)));
    out.push(v);
  });
  if (keys[keys.length - 1] !== '1') {
    keys.push('1');
    out.push(out[out.length - 1] as string);
  }
  return `<animate attributeName="opacity" keyTimes="${keys.join(';')}" values="${out.join(';')}" ${timing(clock)}/>`;
}

export function neonParts(diagram: Diagram, l: FlowLayout, tl: Timeline, clock: Clock): { hooks: RenderHooks; extra: string } {
  const times = moments(tl);
  const frames: Frame[] = times.map((t) => frameAt(tl, t));
  const track = (value: (f: Frame) => number, rest = '0'): string => opacity(clock, times, frames.map((f) => n3(value(f))), rest);

  const hooks: RenderHooks = {
    node: (id) => track((f) => neonNodeLevel(f, id).opacity, '1'),
    glow: (id, channel) => track((f) => neonNodeLevel(f, id).glow[channel as GlowChannel]),
    lit: (id) => track((f) => neonEdgeLevel(f, id)),
  };

  let extra = '<g class="vc-anim">';
  for (const a of tl.actions) {
    const act = a.action;
    if (act.kind !== 'travel') continue;
    const edge = l.edges.find((e) => e.id === act.edgeId);
    if (!edge) continue;
    // The token's place along its edge, sampled from the player's easing.
    const keys: string[] = [];
    const points: string[] = [];
    const key = (t: number, progress: number): void => {
      keys.push(k8(Math.min(1, t / clock.total)));
      points.push(k8(act.reverse ? 1 - progress : progress));
    };
    if (a.start > 0) key(0, 0);
    for (let i = 0; i <= TOKEN_STEPS; i++) key(a.start + ((a.end - a.start) * i) / TOKEN_STEPS, easeInOut(i / TOKEN_STEPS));
    if (a.end < clock.total) key(clock.total, 1);
    const motion = `<animateMotion path="${edge.path}" calcMode="linear" keyTimes="${keys.join(';')}" keyPoints="${points.join(';')}" ${timing(clock)}/>`;
    // As in `frameAt`, a token that starts later than 0 appears just after its start.
    const shown: Array<[number, string]> = [[0, a.start > 0 ? '0' : '1']];
    if (a.start > 0) shown.push([a.start + AFTER, '1']);
    shown.push([a.end, '0']);
    const visible = `<animate attributeName="opacity" calcMode="discrete" keyTimes="${shown.map(([t]) => k8(Math.min(1, t / clock.total))).join(';')}" values="${shown.map(([, v]) => v).join(';')}" ${timing(clock)}/>`;
    extra += neonToken(neonEdgeColor(l, act.edgeId), act.label, ' opacity="0"', neonSpace(l.horizontal).text, motion + visible);
  }

  // Notes and captions: one element per text, shown while the frame shows it.
  const text = (part: Frame, shownAt: (f: Frame) => number): string => {
    const animate = track(shownAt);
    return animate ? `<g opacity="0">${renderDynamic(diagram, l, part)}${animate}</g>` : '';
  };
  const seen = new Set<string>();
  for (const f of frames) {
    for (const note of f.notes) {
      const name = `n${note.target ?? ''}\u0000${note.text}`;
      if (seen.has(name)) continue;
      seen.add(name);
      const same = (x: Frame['notes'][number]): boolean => x.target === note.target && x.text === note.text;
      extra += text({ ...emptyFrame(), notes: [{ ...note, opacity: 1 }] }, (g) => g.notes.find(same)?.opacity ?? 0);
    }
  }
  for (const f of frames) {
    const caption = f.caption;
    if (caption === undefined || seen.has(`c${caption}`)) continue;
    seen.add(`c${caption}`);
    extra += text({ ...emptyFrame(), caption }, (g) => (g.caption === caption ? 1 : 0));
  }
  return { hooks, extra: `${extra}</g>` };
}
