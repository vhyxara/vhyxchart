// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { parse, layout, renderSvg, renderAnimatedSvg, compileTimeline, frameAt, pointAt } from '../src/index.js';
import type { Frame, Point, Route, Timeline } from '../src/index.js';
import { createPlayer } from '../src/browser.js';
import { neon, registerLook } from '../src/neon.js';

registerLook(neon);

const head = (extra = ''): string => `---\nlook: neon\n${extra}---\n`;

/** Two in, one hub, a fan out, taken one by one. */
const AGENT = `flowchart LR
  a[One] --> hub[Hub]
  b[Two] --> hub
  hub --> tool
  tool --> w[first]
  tool --> x[second]
  style hub size:main,icon:bot
  style tool accent:orange
  classDef task size:small,accent:orange
  class w,x task
  scenario s
    together
      a -> hub
      b -> hub
    end
    hub is active
    hub -> tool
    tool is active
    tool -> w
    w is active
    tool -> x
    x is active`;

/** Everything that changes: both directions, states replaced and repeated, pulses, notes, captions, reset. */
const BUSY = `flowchart TB
  a --> b -->|label| c
  c --> a
  b --> d
  d --> d
  scenario s
    caption start here
    a -> b : request
    together
      b -> c
      c -> b : reply
    end
    b is active
    b is active
    b is done
    c is warn
    d is error
    note d : careful
    pulse a, d
    c -> a
    d -> d
    a is skipped
    wait 500
    reset
    caption again
    a -> b
    b is done`;

type Timed = { keys: number[]; values: number[] };

/** The value of a SMIL animation at a fraction of its loop. */
function valueAt(animate: Element, at: number): number {
  const keys = (animate.getAttribute('keyTimes') as string).split(';').map(Number);
  const values = (animate.getAttribute(animate.tagName === 'animateMotion' ? 'keyPoints' : 'values') as string).split(';').map(Number);
  const track: Timed = { keys, values };
  expect(track.keys.length).toBe(track.values.length);
  expect(track.keys[0]).toBe(0);
  // Discrete animations need no key at the end; the others do.
  if (animate.getAttribute('calcMode') !== 'discrete') expect(track.keys[track.keys.length - 1]).toBe(1);
  track.keys.forEach((k, i) => expect(k).toBeGreaterThanOrEqual(track.keys[i - 1] ?? 0));
  let i = 0;
  // Key times are written with eight digits.
  while (i + 1 < keys.length && (keys[i + 1] as number) <= at + 1e-8) i++;
  const from = values[i] as number;
  if (animate.getAttribute('calcMode') === 'discrete' || i + 1 >= keys.length) return from;
  return from + ((values[i + 1] as number) - from) * ((at - (keys[i] as number)) / ((keys[i + 1] as number) - (keys[i] as number)));
}

/** A path of `M` and `C` commands as a route. */
function routeOf(d: string): Route {
  const n = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
  const point = (i: number): Point => ({ x: n[i]!, y: n[i + 1]! });
  const segments = [];
  for (let i = 2; i < n.length; i += 6) segments.push({ p0: point(i - 2), c1: point(i), c2: point(i + 2), p1: point(i + 4) });
  return { segments };
}

interface Picture {
  glow: Map<string, number>;
  tokens: Point[];
  notes: Array<[string, number]>;
  caption: string[];
}

const num = (el: Element, fallback: number): number => Number(el.getAttribute('opacity') ?? fallback);

/** What a drawing shows, given the opacity of any element in it. */
function read(root: ParentNode, opacityOf: (el: Element) => number, placeOf: (token: Element) => Point): Picture {
  const glow = new Map<string, number>();
  for (const node of root.querySelectorAll('[data-vc-node]')) {
    const id = node.getAttribute('data-vc-node')!;
    glow.set(`node ${id}`, opacityOf(node));
    for (const g of node.querySelectorAll('[data-vc-glow]')) {
      const key = `${id} ${g.getAttribute('data-vc-glow')}`;
      const value = opacityOf(g);
      if (glow.has(key)) expect(value).toBeCloseTo(glow.get(key)!, 6);
      glow.set(key, value);
    }
  }
  for (const e of root.querySelectorAll('[data-vc-lit]')) glow.set(`edge ${e.getAttribute('data-vc-lit')}`, opacityOf(e));
  const shown = (el: Element): boolean => opacityOf(el) > 0;
  const tokens = [...root.querySelectorAll('.vc-token')].filter(shown).map(placeOf);
  tokens.sort((p, q) => p.x - q.x || p.y - q.y);
  // Notes and captions: their own opacity, times that of a wrapper that animates them.
  const wrapped = (el: Element): number => {
    const parent = el.parentElement!;
    return parent.querySelector(':scope > animate') ? opacityOf(parent) : 1;
  };
  const notes = [...root.querySelectorAll('.vc-note')]
    .map((n): [string, number] => [n.textContent!, opacityOf(n) * wrapped(n)])
    .filter(([, o]) => o > 0.001)
    .sort();
  const caption = [...root.querySelectorAll('.vc-caption')].filter((c) => wrapped(c) > 0.5).map((c) => c.textContent!);
  return { glow, tokens, notes, caption };
}

function compare(source: string, scenario: number): { compared: number; glow: number; position: number } {
  const host = document.createElement('div');
  document.body.append(host);
  const player = createPlayer(host, source, { autoplay: false, scenario });
  const { diagram } = parse(source);
  const hold = 1600;
  const svg = new DOMParser().parseFromString(renderAnimatedSvg(diagram, { scenario, hold }), 'image/svg+xml');
  expect(svg.querySelector('parsererror')).toBeNull();
  const tl = player.timeline;
  const worst = { compared: 0, glow: 0, position: 0 };
  for (const step of tl.steps) {
    for (const time of [step.start, (step.start + step.end) / 2, step.end]) {
      player.seek(time);
      const at = time / (tl.duration + hold);
      const live = read(
        host.querySelector('.vc-stage svg')!,
        (el) => num(el, 1),
        (token) => {
          const [, x, y] = /translate\(([-\d.]+),([-\d.]+)\)/.exec(token.getAttribute('transform')!)!;
          return { x: Number(x), y: Number(y) };
        },
      );
      const exported = read(
        svg.documentElement,
        (el) => {
          const animate = el.querySelector(':scope > animate[attributeName="opacity"]');
          return animate ? valueAt(animate, at) : num(el, 1);
        },
        (token) => {
          const motion = token.querySelector(':scope > animateMotion')!;
          return pointAt(routeOf(motion.getAttribute('path')!), valueAt(motion, at));
        },
      );
      const when = `at ${time}ms`;
      expect([...exported.glow.keys()].sort(), when).toEqual([...live.glow.keys()].sort());
      for (const [key, value] of live.glow) {
        const off = Math.abs(exported.glow.get(key)! - value);
        worst.glow = Math.max(worst.glow, off);
        expect(off, `${key} ${when}`).toBeLessThanOrEqual(0.15);
      }
      expect(exported.tokens.length, when).toBe(live.tokens.length);
      live.tokens.forEach((p, i) => {
        const off = Math.hypot(exported.tokens[i]!.x - p.x, exported.tokens[i]!.y - p.y);
        worst.position = Math.max(worst.position, off);
        expect(off, `token ${when}`).toBeLessThanOrEqual(2);
      });
      expect(exported.notes.map((n) => n[0]), when).toEqual(live.notes.map((n) => n[0]));
      live.notes.forEach(([, o], i) => expect(Math.abs(exported.notes[i]![1] - o)).toBeLessThanOrEqual(0.15));
      expect(exported.caption, when).toEqual(live.caption);
      worst.compared++;
    }
  }
  player.destroy();
  host.remove();
  return worst;
}

describe('neon: player and animated export show the same thing', () => {
  it.each([
    ['agent', head() + AGENT],
    ['busy', head() + BUSY],
    ['busy at speed 2', head('speed: 2\n') + BUSY],
    ['busy at speed 0.5', head('speed: 0.5\n') + BUSY],
  ])('at the start, middle and end of every step: %s', (_, source) => {
    const worst = compare(source, 0);
    expect(worst.compared).toBeGreaterThan(20);
    expect(worst.glow).toBeLessThan(0.05);
    expect(worst.position).toBeLessThan(1);
  });

  it('also between those moments', () => {
    const source = head() + BUSY;
    const { diagram } = parse(source);
    const tl = compileTimeline(diagram, 0);
    const svg = new DOMParser().parseFromString(renderAnimatedSvg(diagram), 'image/svg+xml').documentElement;
    const l = layout(diagram);
    for (let time = 0; time <= tl.duration; time += 37) {
      const still = new DOMParser().parseFromString(renderSvg(diagram, l, { frame: frameAt(tl, time) }), 'image/svg+xml').documentElement;
      for (const e of still.querySelectorAll('[data-vc-lit]')) {
        const id = e.getAttribute('data-vc-lit');
        const animate = svg.querySelector(`[data-vc-lit="${id}"] > animate`);
        expect(Math.abs((animate ? valueAt(animate, time / (tl.duration + 1600)) : 0) - num(e, 1)), `${id} ${time}`).toBeLessThan(0.15);
      }
    }
  });

  it('plays every scenario in one export, resetting between them', () => {
    const { diagram } = parse(`${head()}flowchart\n a --> b\n scenario one\n a -> b\n b is done\n scenario two\n a is active`);
    const svg = renderAnimatedSvg(diagram);
    const glow = new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector('[data-vc-lit="a->b"] > animate')!;
    expect(glow.getAttribute('values')!.split(';').pop()).toBe('0');
  });

  it('moves nothing without a story', () => {
    const { diagram } = parse(`${head()}flowchart\n a --> b`);
    expect(renderAnimatedSvg(diagram)).not.toContain('<animate');
  });
});

describe('glow in a frame', () => {
  const timeline = (body: string, config = ''): Timeline => compileTimeline(parse(`---\nlook: neon\n${config}---\nflowchart\n a --> b\n scenario s\n${body}`).diagram, 0);
  const at = (tl: Timeline, t: number): Frame => frameAt(tl, t);

  it('rises on an edge in 150 ms, holds while travelled, then falls to half in 300 ms and stays', () => {
    const tl = timeline(' a -> b\n wait 2000');
    const edge = (t: number): number => at(tl, t).edgeGlow!['a->b'] ?? 0;
    expect([0, 75, 150, 500, 900, 1050, 1200, 2800].map(edge)).toEqual([0, 0.5, 1, 1, 1, 0.75, 0.5, 0.5]);
  });

  it('keeps those times in step with the speed', () => {
    const tl = timeline(' a -> b\n wait 2000', 'speed: 2\n');
    expect([75, 450, 600].map((t) => at(tl, t).edgeGlow!['a->b'])).toEqual([1, 1, 0.5]);
  });

  it('never dims a settled edge when it is travelled again', () => {
    const tl = timeline(' a -> b\n wait 600\n b -> a');
    const start = tl.steps[2]!.start;
    expect(at(tl, start + 1).edgeGlow!['a->b']).toBe(0.5);
    expect(at(tl, start + 150).edgeGlow!['a->b']).toBe(1);
  });

  it('rises on a box during its state step, stays, restarts for a new state and ends at reset', () => {
    const tl = timeline(' b is active\n wait 500\n b is active\n b is done\n wait 100\n reset');
    const node = (t: number): number | undefined => at(tl, t).nodeGlow!['b'];
    expect([0, 190, 380, 600, 900].map(node)).toEqual([0, 0.5, 1, 1, 1]);
    const done = tl.steps[3]!;
    expect(node(done.start + 190)).toBe(0.5);
    expect(node(done.end)).toBe(1);
    expect(node(tl.duration)).toBeUndefined();
    expect(at(tl, tl.duration).edgeGlow).toEqual({});
  });
});
