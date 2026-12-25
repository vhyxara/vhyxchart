// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { parse, layout, render, renderSvg, renderAnimatedSvg, compileTimeline, frameAt, pointAt, ChartErrorCode } from '../src/index.js';
import type { FlowDiagram, FlowLayout, LaidOutEdge, Point, Route } from '../src/index.js';
import { createPlayer } from '../src/browser.js';
import { ICONS } from '../src/icons/drawings.generated.js';
import { neon as neonLook, registerLook } from '../src/neon.js';

registerLook(neonLook);

const flow = (source: string): { d: FlowDiagram; l: FlowLayout; warnings: Array<[number, string]> } => {
  const { diagram, diagnostics } = parse(source);
  expect(diagnostics.filter((x) => x.severity === 'error')).toEqual([]);
  return { d: diagram as FlowDiagram, l: layout(diagram) as FlowLayout, warnings: diagnostics.map((x) => [x.line, x.message]) };
};
const neon = (body: string, direction = 'LR'): ReturnType<typeof flow> => flow(`---\nlook: neon\n---\nflowchart ${direction}\n${body}`);
const lookOf = (source: string, id: string): unknown => flow(source).d.nodes.find((n) => n.id === id)?.look;
const edge = (l: FlowLayout, id: string): LaidOutEdge => l.edges.find((e) => e.id === id) as LaidOutEdge;
const start = (e: LaidOutEdge): Point => (e.route.segments[0] as Route['segments'][number]).p0;
const end = (e: LaidOutEdge): Point => (e.route.segments[e.route.segments.length - 1] as Route['segments'][number]).p1;

function parseXml(svg: string): Document {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const err = doc.querySelector('parsererror');
  if (err) throw new Error(err.textContent ?? 'xml error');
  return doc;
}
const idsOf = (svg: string): string[] => [...parseXml(svg).querySelectorAll('[id]')].map((e) => e.getAttribute('id') as string);

// A small file of its own with the same pattern as a typical agent flow: two in, one big box, four out.
const AGENT = `  a[One] --> hub[Hub]
  b[Two] --> hub
  hub --> tool
  tool --> w[first]
  tool --> x[second]
  tool --> y[third]
  tool --> z[fourth]
  style hub size:main,icon:bot,badge:code
  style tool accent:orange,icon:terminal
  classDef task size:small,accent:orange
  class w,x,y,z task
  scenario s
    together
      a -> hub
      b -> hub
    end
    hub is active
    hub -> tool
    tool is done`;

describe('look settings', () => {
  const base = 'flowchart LR\n  a[A] --> b(B)\n';

  it('reads settings from classDef, class, ::: and style, in any order', () => {
    expect(lookOf(`${base}  class a x\n  classDef x icon:bot,badge:code,size:main,accent:blue`, 'a')).toEqual({ icon: 'bot', badge: 'code', size: 'main', accent: 'blue' });
    expect(lookOf('flowchart\n a:::x\n classDef x size:small', 'a')).toEqual({ size: 'small' });
  });

  it('lets style win over classes, and a later class over an earlier one', () => {
    const src = `${base}  classDef one icon:bot,accent:red\n  classDef two icon:bug\n  class a one\n  class a two\n`;
    expect(lookOf(src, 'a')).toEqual({ icon: 'bug', accent: 'red' });
    expect(lookOf(`${src}  style a icon:code`, 'a')).toEqual({ icon: 'code', accent: 'red' });
    expect(lookOf(`flowchart\n a\n style a accent:green\n classDef c accent:red\n class a c`, 'a')).toEqual({ accent: 'green' });
  });

  it('normalises hex accents', () => {
    expect(lookOf(`${base}  style a accent:#F0a`, 'a')).toEqual({ accent: '#ff00aa' });
  });

  it.each([
    ['icon:nope'],
    ['badge:nope'],
    ['icon:__proto__'],
    ['icon:constructor'],
    ['size:huge'],
    ['accent:teal'],
    ['accent:#12'],
    ['accent:url(#x)'],
  ])('warns with the line number and ignores %s', (setting) => {
    const { d, warnings } = flow(`${base}  style a ${setting}`);
    expect(warnings.map((w) => w[0])).toEqual([3]);
    expect(d.nodes[0]?.look).toBeUndefined();
    expect(render(`${base}  style a ${setting}`).svg).not.toContain('vc-icon');
  });

  it('keeps an earlier valid value when a later one is refused', () => {
    expect(lookOf(`${base}  classDef c icon:bot\n  class a c\n  style a icon:nope`, 'a')).toEqual({ icon: 'bot' });
  });

  it('allows icons and badges on rectangle and rounded boxes only', () => {
    const { d, warnings } = flow('flowchart\n a{A}\n style a icon:bot,badge:code,accent:red');
    expect(warnings.map((w) => w[0])).toEqual([3, 3]);
    expect(d.nodes[0]?.look).toEqual({ accent: 'red' });
  });

  it.each([['sequenceDiagram\n  A->>B: hi'], ['array [1,2]'], ['stateDiagram-v2\n  [*] --> a']])('warns for look on %s and draws it as before', (body) => {
    const src = `---\nlook: neon\n---\n${body}`;
    expect(parse(src).diagnostics.map((x) => [x.line, x.code])).toEqual([[2, ChartErrorCode.BAD_LOOK]]);
    // Same line numbers, so only the setting differs.
    expect(render(src).svg).toBe(render(`---\nspeed: 1\n---\n${body}`).svg);
  });

  it('warns for an unknown look name', () => {
    const src = '---\nlook: chalk\n---\nflowchart\n a --> b';
    expect(parse(src).diagnostics.map((x) => [x.line, x.code])).toEqual([[2, ChartErrorCode.BAD_LOOK]]);
    expect(render(src).svg).toBe(render('---\nspeed: 1\n---\nflowchart\n a --> b').svg);
  });

  it('keeps commas inside brackets in style values', () => {
    const { d } = flow('flowchart\n a\n style a fill:rgb(255,0,0),stroke:#000\n classDef c fill:rgba(1,2,3,.5)');
    expect(d.nodes[0]?.style).toEqual({ fill: 'rgb(255,0,0)', stroke: '#000' });
    expect(d.classDefs['c']).toEqual({ fill: 'rgba(1,2,3,.5)' });
    expect(render('flowchart\n a\n style a fill:rgb(255,0,0)').svg).toContain('fill:rgb(255,0,0)');
  });

  it('splits unbalanced brackets as before', () => {
    expect(flow('flowchart\n a\n style a fill:rgb(1,stroke:red').d.nodes[0]?.style).toEqual({ fill: 'rgb(1', stroke: 'red' });
  });

  it('draws icon, badge, size and accent without look: neon, and adds nothing to other files', () => {
    const plain = render('flowchart\n a[A] --> b').svg;
    const styled = render('flowchart\n a[A] --> b\n style a icon:bot,badge:code,size:main,accent:orange').svg;
    expect(parseXml(styled).querySelectorAll('.vc-icon')).toHaveLength(2);
    expect(styled).toContain('stroke:var(--vc-orange)');
    // The one place a plain drawing names neon: the rule that keeps its dark colours off a neon drawing beside it.
    const own = (svg: string): string => svg.replace(':where(:not(.vc-neon))', '');
    expect(own(styled)).not.toContain('vc-neon');
    for (const marker of ['vc-icon', 'vc-neon', 'vc-nx', '<filter', '<pattern']) expect(own(plain)).not.toContain(marker);
  });

  it('grows a box for a long label', () => {
    const size = (label: string, setting: string): number => neon(`  a[${label}]\n  style a ${setting}`).l.nodes[0]!.width;
    for (const s of ['size:main,badge:code', 'size:normal,icon:bot', 'size:small,icon:bot']) {
      expect(size('W'.repeat(40), s)).toBeGreaterThan(size('ab', s) + 400);
    }
  });

  it('ships the icons the proof needs', () => {
    for (const name of ['git-branch', 'file-text', 'bot', 'code', 'terminal', 'square-terminal', 'download', 'package', 'circle-play', 'bug']) expect(ICONS.has(name)).toBe(true);
  });
});

describe('neon layout', () => {
  it('uses the neon sizes and gaps, with the middles on one line', () => {
    const { l } = neon(AGENT);
    const n = Object.fromEntries(l.nodes.map((x) => [x.id, x]));
    expect([n['hub']!.width, n['hub']!.height]).toEqual([456, 432]);
    expect([n['a']!.width, n['a']!.height]).toEqual([220, 216]);
    expect([n['w']!.width, n['w']!.height]).toEqual([230, 90]);
    const mid = n['hub']!.y;
    for (const y of [n['tool']!.y, (n['a']!.y + n['b']!.y) / 2, (n['w']!.y + n['z']!.y) / 2, (n['x']!.y + n['y']!.y) / 2]) expect(Math.abs(y - mid)).toBeLessThanOrEqual(2);
    expect(n['b']!.y - n['a']!.y - 216).toBeCloseTo(66);
    expect(n['x']!.y - n['w']!.y - 90).toBeCloseTo(28);
    expect([l.width, l.height]).toEqual([1596, 578]);
  });

  it('draws straight lines: every segment is level, upright or a corner', () => {
    for (const direction of ['LR', 'RL', 'TB', 'BT']) {
      for (const e of neon(AGENT, direction).l.edges) {
        for (const { p0, p1, c1, c2 } of e.route.segments) {
          const straight = Math.abs(p0.x - p1.x) < 0.01 || Math.abs(p0.y - p1.y) < 0.01;
          const corner = Math.abs(c1.x - p0.x) < 0.01 ? Math.abs(c2.y - p1.y) < 0.01 : Math.abs(c1.y - p0.y) < 0.01 && Math.abs(c2.x - p1.x) < 0.01;
          expect(straight || corner).toBe(true);
        }
      }
    }
  });

  it.each(['LR', 'RL', 'TB', 'BT'])('shares fan-in and fan-out trunks, %s', (direction) => {
    const { l } = neon(AGENT, direction);
    const into = [edge(l, 'a->hub'), edge(l, 'b->hub')];
    expect(new Set(into.map((e) => e.shared)).size).toBe(1);
    expect(into[0]!.shared).toBeDefined();
    expect(end(into[0]!)).toEqual(end(into[1]!));
    expect(start(into[0]!)).not.toEqual(start(into[1]!));
    const out = ['w', 'x', 'y', 'z'].map((t) => edge(l, `tool->${t}`));
    expect(new Set(out.map((e) => e.shared)).size).toBe(1);
    for (const e of out) expect(start(e)).toEqual(start(out[0]!));
    // Each edge still runs from its own box to its own box.
    const hub = l.nodes.find((n) => n.id === 'hub')!;
    for (const e of into) {
      const p = end(e);
      expect(Math.max(Math.abs(p.x - hub.x) - hub.width / 2, Math.abs(p.y - hub.y) - hub.height / 2)).toBeCloseTo(0, 1);
    }
  });

  it('does not share between colours', () => {
    const { l } = neon('  s --> a\n  s --> b\n  style b accent:orange');
    expect(l.edges.map((e) => e.shared)).toEqual([undefined, undefined]);
    expect(start(l.edges[0]!)).not.toEqual(start(l.edges[1]!));
  });

  it('shares between boxes whose accents give the same colour', () => {
    expect(neon('  s --> a\n  s --> b\n  style b accent:blue').l.edges[0]!.shared).toBeDefined();
  });

  it.each([['-.->'], ['==>'], ['---'], ['<-->'], ['--o']])('does not share between --> and %s', (op) => {
    expect(neon(`  s --> a\n  s ${op} b`).l.edges.map((e) => e.shared)).toEqual([undefined, undefined]);
  });

  it('does not share labelled edges', () => {
    const { l } = neon('  s -->|go| a\n  s --> b\n  s --> c');
    expect(l.edges.map((e) => e.shared !== undefined)).toEqual([false, true, true]);
    expect(start(l.edges[0]!)).not.toEqual(start(l.edges[1]!));
  });

  it('puts an edge with two possible groups in the first one formed', () => {
    // s->t could go out of s with s->u, or into t with r->t. The pair declared first wins.
    const out = neon('  s --> t\n  s --> u\n  r --> t').l;
    expect(edge(out, 's->t').shared).toBe(edge(out, 's->u').shared);
    expect(edge(out, 's->t').shared).toMatch(/^out s/);
    expect(edge(out, 'r->t').shared).toBeUndefined();
    const into = neon('  s --> t\n  r --> t\n  s --> u').l;
    expect(edge(into, 's->t').shared).toMatch(/^in t/);
    expect(edge(into, 'r->t').shared).toBe(edge(into, 's->t').shared);
    expect(edge(into, 's->u').shared).toBeUndefined();
  });

  it('does not run backward and skipping edges through boxes', () => {
    const body = '  a --> b --> c --> d\n  a --> d\n  d --> a\n  c --> a\n  b --> e --> d';
    for (const direction of ['LR', 'RL', 'TB', 'BT']) {
      const { l } = neon(body, direction);
      for (const e of l.edges) {
        for (const n of l.nodes) {
          if (n.id === e.from || n.id === e.to) continue;
          for (const s of e.route.segments) {
            for (let t = 0; t <= 1; t += 0.05) {
              const x = s.p0.x + (s.p1.x - s.p0.x) * t;
              const y = s.p0.y + (s.p1.y - s.p0.y) * t;
              const straight = Math.abs(s.p0.x - s.p1.x) < 0.01 || Math.abs(s.p0.y - s.p1.y) < 0.01;
              if (straight) expect(Math.abs(x - n.x) < n.width / 2 && Math.abs(y - n.y) < n.height / 2, `${direction} ${e.id} crosses ${n.id}`).toBe(false);
            }
          }
        }
      }
    }
  });

  it('joins middle branches of a shared line squarely and rounds the outer ones', () => {
    const { l } = neon(AGENT);
    const corners = (id: string): number => edge(l, id).route.segments.filter((s) => Math.abs(s.p0.x - s.p1.x) > 1 && Math.abs(s.p0.y - s.p1.y) > 1).length;
    expect(['w', 'x', 'y', 'z'].map((t) => corners(`tool->${t}`))).toEqual([1, 0, 0, 1]);
    // Two branches only: both stay rounded.
    expect([corners('a->hub'), corners('b->hub')]).toEqual([2, 2]);
  });

  it('leaves room for a self loop beside a small box', () => {
    for (const direction of ['LR', 'TB']) {
      const { l } = neon('  s --> a\n  s --> b\n  a --> a\n  classDef t size:small\n  class a,b t', direction);
      const b = l.nodes.find((n) => n.id === 'b')!;
      const loop = edge(l, 'a->a').route;
      for (let t = 0; t <= 1; t += 0.05) {
        const p = pointAt(loop, t);
        expect(Math.abs(p.x - b.x) < b.width / 2 && Math.abs(p.y - b.y) < b.height / 2).toBe(false);
      }
    }
  });

  it('keeps two opposite edges apart', () => {
    const { l } = neon('  a --> b\n  b --> a');
    expect(start(l.edges[0]!).y).not.toBeCloseTo(end(l.edges[1]!).y, 0);
  });

  it('handles self loops, groups, every shape and an empty diagram', () => {
    expect(() => neon('  subgraph g\n  a[(db)] --> b{x} --> c((y)) --> d([z])\n  end\n  d --> d\n  e[/p/] ~~~ a')).not.toThrow();
    expect(() => render('---\nlook: neon\n---\nflowchart LR')).not.toThrow();
  });
});

describe('neon drawing', () => {
  const source = `---\nlook: neon\ntheme: light\n---\nflowchart LR\n${AGENT}`;

  it('is dark whatever theme is asked for, and paints its own background', () => {
    const svg = render(source, { theme: 'light', background: false }).svg;
    const root = parseXml(svg).documentElement;
    expect(root.getAttribute('data-vc-theme')).toBe('dark');
    expect(root.querySelector('.vc-bg')).not.toBeNull();
    expect(root.getAttribute('class')).toBe('vc vc-flow vc-neon');
  });

  it('colours a line like the box it points to', () => {
    const doc = parseXml(render(source).svg);
    const stroke = (id: string): string => doc.querySelector(`[data-vc-edge="${id}"] path`)!.getAttribute('style')!;
    expect(stroke('a->hub')).toContain('stroke:#14b4ff');
    expect(stroke('hub->tool')).toContain('stroke:#ff9350');
  });

  it('gives every filter an area in drawing units that covers a straight line', () => {
    const { d, l } = neon('  a --> b\n  c[C]', 'LR');
    const down = neon('  a --> b', 'TB');
    for (const [diagram, lay] of [[d, l], [down.d, down.l]] as const) {
      const tl = { frame: { ...frameAt(compileTimeline(diagram, 0), 0), activeEdges: { 'a->b': 1 } } };
      for (const svg of [renderSvg(diagram, lay), renderSvg(diagram, lay, tl)]) {
        const filters = [...parseXml(svg).querySelectorAll('filter')];
        expect(filters.length).toBeGreaterThan(0);
        for (const f of filters) {
          expect(f.getAttribute('filterUnits')).toBe('userSpaceOnUse');
          expect(Number(f.getAttribute('width'))).toBeGreaterThan(0);
          expect(Number(f.getAttribute('height'))).toBeGreaterThan(0);
        }
        const used = parseXml(svg).querySelector('[data-vc-lit="a->b"] path')!.getAttribute('style')!;
        const f = parseXml(svg).querySelector(`filter[id="${/url\(#([^)]+)\)/.exec(used)![1]}"]`)!;
        const e = lay.edges[0]!;
        for (const p of [start(e), end(e)]) {
          expect(p.x - Number(f.getAttribute('x'))).toBeGreaterThan(20);
          expect(Number(f.getAttribute('x')) + Number(f.getAttribute('width')) - p.x).toBeGreaterThan(20);
          expect(p.y - Number(f.getAttribute('y'))).toBeGreaterThan(20);
          expect(Number(f.getAttribute('y')) + Number(f.getAttribute('height')) - p.y).toBeGreaterThan(20);
        }
      }
    }
  });

  it('keeps the glow of activity thin, and adds the same widths to a thick line', () => {
    const { d, l } = neon('  a --> b\n  a ==> c', 'LR');
    const doc = parseXml(renderSvg(d, l));
    const widthOf = (el: { getAttribute(name: string): string | null }): number => Number(/stroke-width:([\d.]+)/.exec(el.getAttribute('style')!)![1]);
    const lit = (id: string): number[] => [...doc.querySelectorAll(`[data-vc-lit="${id}"] path`)].slice(0, 3).map(widthOf);
    // Halo, colour, white centre; the arrow head has no stroke.
    expect(lit('a->b')).toEqual([9, 3.6, 1]);
    expect(lit('a->c')).toEqual([11.8, 6.4, 1]);
    const box = [...doc.querySelectorAll('[data-vc-node="a"] [data-vc-glow="accent"] rect')];
    expect(box.map(widthOf)).toEqual([10, 2.8]);
    const deviation = (el: { getAttribute(name: string): string | null }): string => {
      const id = /url\(#([^)]+)\)/.exec(el.getAttribute('style')!)![1];
      return doc.querySelector(`filter[id="${id}"] feGaussianBlur`)!.getAttribute('stdDeviation')!;
    };
    expect(deviation(box[0]!)).toBe('8');
    expect(deviation(doc.querySelector('[data-vc-lit="a->b"] path')!)).toBe('5');
  });

  it('marks the active node and edge of a frame, and never scales a box', () => {
    const { diagram } = parse(source);
    const l = layout(diagram);
    const tl = compileTimeline(diagram, 0);
    const travel = parseXml(renderSvg(diagram, l, { frame: frameAt(tl, 100) }));
    expect(Number(travel.querySelector('[data-vc-lit="a->hub"]')!.getAttribute('opacity'))).toBeGreaterThan(0.5);
    expect(travel.querySelector('[data-vc-lit="hub->tool"]')!.getAttribute('opacity')).toBe('0');
    for (let t = 0; t <= tl.duration; t += 100) {
      for (const n of parseXml(renderSvg(diagram, l, { frame: frameAt(tl, t) })).querySelectorAll('[data-vc-node]')) expect(n.getAttribute('transform')).not.toContain('scale');
    }
  });

  it('colours built-in classes, so their meaning is not lost', () => {
    const colour = (body: string): string => parseXml(render(`---\nlook: neon\n---\nflowchart LR\n${body}`).svg).querySelector('[data-vc-edge] path')!.getAttribute('style')!;
    expect(colour(' a --> b:::success')).toContain('#34d399');
    expect(colour(' a --> b:::danger')).toContain('#f87171');
    expect(colour(' a --> b:::warning')).toContain('#ff9350');
    expect(colour(' a --> b:::danger:::success')).toContain('#34d399');
    expect(colour(' a --> b:::danger\n style b accent:purple')).toContain('#8b5cf6');
  });

  it('has no flowing dashes, CSS animation or transition', () => {
    const svg = render(source).svg;
    // The neon drawing's own rules, which come after the stylesheet it shares.
    const own = svg.slice(svg.indexOf('svg.vc-neon[data-vc-id'), svg.indexOf('</style>'));
    expect(own).toContain('{transition:none;animation:none}');
    expect(own.replace('{transition:none;animation:none}', '')).not.toMatch(/transition|animation/);
    expect(render('---\nlook: neon\n---\nflowchart\n a --> b').svg).not.toContain('vc-ambient"');
  });

  it('gives the same output for the same input, with no outside reference', () => {
    expect(render(source).svg).toBe(render(source).svg);
    expect(render(source, { animated: true }).svg).toBe(render(source, { animated: true }).svg);
    const svg = render(source).svg.replace('xmlns="http://www.w3.org/2000/svg"', '');
    expect(svg).not.toMatch(/https?:|@import|<image|href=/);
  });

  it('keeps ids apart when only the colour of the last box differs', () => {
    const chain = (last: string): string => `---\nlook: neon\n---\nflowchart LR\n  ${Array.from({ length: 30 }, (_, i) => `n${i}`).join(' --> ')}\n  style n29 accent:${last}`;
    const classic = (last: string): string => chain(last).replace('---\nlook: neon\n---\n', '');
    for (const make of [chain, classic]) {
      const a = render(make('red')).svg;
      const b = render(make('green')).svg;
      const id = (s: string): string => parseXml(s).documentElement.getAttribute('data-vc-id')!;
      expect(id(a)).not.toBe(id(b));
      expect(idsOf(a).filter((x) => idsOf(b).includes(x))).toEqual([]);
      expect(new Set(idsOf(a)).size).toBe(idsOf(a).length);
    }
  });

  it('resolves every url(#…) reference', () => {
    const svg = render(source).svg;
    const ids = new Set(idsOf(svg));
    for (const [, ref] of svg.matchAll(/url\(#([^)]+)\)/g)) expect(ids.has(ref!), ref).toBe(true);
  });
});

describe('neon player', () => {
  it('is dark with its own background, follows the frame, and never scales a box', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const player = createPlayer(host, `---\nlook: neon\ntheme: light\n---\nflowchart LR\n${AGENT}`, { autoplay: false, theme: 'light' });
    expect(host.querySelector('.vc-player')!.getAttribute('data-vc-theme')).toBe('dark');
    expect(host.querySelector('svg .vc-bg')).not.toBeNull();
    const lit = (id: string): Element => host.querySelector(`[data-vc-lit="${id}"]`)!;
    player.seek(200);
    expect(Number(lit('a->hub').getAttribute('opacity'))).toBe(1);
    player.seek(player.timeline.duration);
    expect(Number(lit('a->hub').getAttribute('opacity'))).toBe(0.5);
    for (let t = 0; t <= player.timeline.duration; t += 100) {
      player.seek(t);
      for (const n of host.querySelectorAll('[data-vc-node]')) expect(n.getAttribute('transform')).not.toContain('scale');
    }
    player.destroy();
    host.remove();
  });
});

describe('aspect', () => {
  const box = (svg: string): number[] => parseXml(svg).documentElement.getAttribute('viewBox')!.split(' ').map(Number);

  it.each([16 / 9, '16:9', 1, '1:2'])('pads evenly to %s, background included', (aspect) => {
    const src = 'flowchart LR\n  a --> b --> c';
    const plain = box(render(src).svg);
    const svg = render(src, { aspect }).svg;
    const [x, y, w, h] = box(svg) as [number, number, number, number];
    const ratio = typeof aspect === 'number' ? aspect : Number(aspect.split(':')[0]) / Number(aspect.split(':')[1]);
    expect(w / h).toBeCloseTo(ratio, 2);
    expect(w).toBeGreaterThanOrEqual(plain[2]!);
    expect(h).toBeGreaterThanOrEqual(plain[3]!);
    expect(-x).toBeCloseTo((w - plain[2]!) / 2, 1);
    expect(-y).toBeCloseTo((h - plain[3]!) / 2, 1);
    const bg = parseXml(svg).querySelector('.vc-bg')!;
    expect(['x', 'y', 'width', 'height'].map((a) => Number(bg.getAttribute(a)))).toEqual([x, y, w, h]);
  });

  it('applies to the animated export, with and without a story', () => {
    for (const src of ['flowchart LR\n  a --> b', 'flowchart LR\n  a --> b\nscenario s\n  a -> b']) {
      const [, , w, h] = box(renderAnimatedSvg(parse(src).diagram, { aspect: '16:9' }));
      expect(w! / h!).toBeCloseTo(16 / 9, 2);
    }
  });

  it.each([0, -1, NaN, Infinity, 'wide', '1:0', '0:1', ''])('ignores %s', (aspect) => {
    const src = 'flowchart\n a --> b';
    expect(render(src, { aspect }).svg).toBe(render(src).svg);
  });
});
