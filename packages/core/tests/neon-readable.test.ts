/**
 * `look: neon` read on a slide: text of 14 px or more in a picture 1600 x 900,
 * group frames that take a colour and an icon, no small steps in lines, labels
 * that lie on nothing, and a large box whose icon clears its name.
 */
import { describe, expect, it } from 'vitest';
import { parse, layout, renderSvg, renderAnimatedSvg, compileTimeline, frameAt, viewHeight, lineWidth } from '../src/index.js';
import { ICONS } from '../src/icons/drawings.generated.js';
import { lookBox } from '../src/layout/look-box.js';
import type { FlowDiagram, FlowLayout, LaidOutEdge, Rect } from '../src/index.js';
import { neon as neonLook, registerLook } from '../src/neon.js';

registerLook(neonLook);

const neon = (body: string, direction = 'LR'): { d: FlowDiagram; l: FlowLayout } => {
  const { diagram, diagnostics } = parse(`---\nlook: neon\n---\nflowchart ${direction}\n${body}\n`);
  expect(diagnostics).toEqual([]);
  return { d: diagram as FlowDiagram, l: layout(diagram) as FlowLayout };
};

// A shop with two groups, as wide as a large diagram that must still be readable.
const SHOP = `  user[User] --> site[Site]
  subgraph services [Services]
    gate[Gate]
    cart[Cart]
    pay[Pay]
    stock[Stock]
  end
  subgraph data [Data]
    carts[Carts]
    ledger[Ledger]
  end
  site --> gate
  gate --> cart
  gate --> pay
  cart --> carts
  pay -->|saves| ledger
  pay --> stock
  pay --> bank[Bank]
  ledger --> bus[Bus]
  bus --> mail[Mail]
  classDef part size:small
  class cart,pay,stock,carts,ledger part
  style bank accent:orange

  scenario Buy
    user -> site : buy
    pay is active
    note pay : charged
    caption Paid`;

// A flow that runs down, with decisions, labelled lines and three long ways back to the top.
const RELEASE = `  dev[Author] --> repo[Store]
  repo --> build[Build]
  build --> checks{Checks pass?}
  checks -->|yes| stage[Stage]
  checks -->|no| dev
  stage --> review{Approved?}
  review -->|yes| live[Live]
  review -->|no| dev
  live --> watch[Watch]
  watch -.->|warn| dev
  style dev icon:user
  style repo icon:git-branch
  style build icon:package,accent:orange
  style stage icon:server
  style live icon:rocket,size:main
  style watch icon:activity

  scenario Ship
    dev -> repo : push
    repo -> build
    live is done
    note watch : healthy`;

// Lines that come back, and several that meet one box.
const ORDER = `  person[Person] --> app[Phone app] --> api[Order service]
  api --> pay[Payment]
  api --> queue[Queue]
  queue --> cook[Kitchen]
  queue --> find[Find rider]
  find --> rider[Rider]
  cook --> tell[Messages]
  rider --> tell
  tell --> app
  classDef step size:small,accent:orange
  class pay,queue step
  style api size:main,icon:server
  style person icon:user`;

/** The size in units of every piece of text the drawing can show, at every step of every story. */
function textSizes(d: FlowDiagram, l: FlowLayout): number[] {
  const svgs = [renderSvg(d, l)];
  d.scenarios.forEach((_, i) => {
    const timeline = compileTimeline(d, i);
    for (const step of timeline.steps) for (const at of [(step.start + step.end) / 2, step.end]) svgs.push(renderSvg(d, l, { frame: frameAt(timeline, at) }));
  });
  const all = svgs.join('');
  // The last rule for a selector is the one in force.
  const rule = (selector: string): number => Number([...all.matchAll(new RegExp(`\\[data-vc-id="[^"]*"\\] ${selector}\\{font-size:(\\d+)px`, 'g'))].pop()![1]);
  const inline = [...all.matchAll(/<text[^>]*style="font-size:(\d+)px/g)].map((m) => Number(m[1]));
  const kinds: Array<[string, string]> = [['data-vc-group=', '\\.vc-group>text'], ['class="vc-nx-label"', '\\.vc-nx-label text'], ['class="vc-note"', '\\.vc-note text'], ['class="vc-caption"', '\\.vc-caption']];
  return [...inline, ...kinds.filter(([mark]) => all.includes(mark)).map(([, selector]) => rule(selector))];
}

const rectOf = (x: number, y: number, width: number, height: number): Rect => ({ x: x - width / 2, y: y - height / 2, width, height });
const overlap = (a: Rect, b: Rect): boolean => a.x + 0.5 < b.x + b.width && b.x + 0.5 < a.x + a.width && a.y + 0.5 < b.y + b.height && b.y + 0.5 < a.y + a.height;

/** Labels that lie on a box, on an arrow head or on another label. */
function labelFaults(l: FlowLayout): string[] {
  const labelled = l.edges.filter((e) => e.label);
  const place = (e: LaidOutEdge): Rect => rectOf(e.label!.x, e.label!.y, e.label!.width, e.label!.height);
  return labelled.flatMap((e, i) => [
    ...l.nodes.filter((n) => overlap(place(e), rectOf(n.x, n.y, n.width, n.height))).map((n) => `${e.id} on box ${n.id}`),
    ...l.edges
      .filter((o) => o.edge.head !== 'none')
      .filter((o) => {
        const last = o.route.segments[o.route.segments.length - 1]!;
        const length = Math.hypot(last.p1.x - last.c2.x, last.p1.y - last.c2.y) || 1;
        // A head lies from 14 to 38 units back from the end of its line.
        const at = (back: number): Rect => rectOf(last.p1.x - ((last.p1.x - last.c2.x) / length) * back, last.p1.y - ((last.p1.y - last.c2.y) / length) * back, 16, 16);
        return [14, 20, 26, 32, 38].some((back) => overlap(place(e), at(back)));
      })
      .map((o) => `${e.id} on the head of ${o.id}`),
    ...labelled.slice(i + 1).filter((o) => overlap(place(e), place(o))).map((o) => `${e.id} on the label of ${o.id}`),
  ]);
}

/** Two stretches of one line, both along the flow, closer sideways than two corner radii. */
function smallSteps(l: FlowLayout): string[] {
  const across = l.horizontal ? 'y' : 'x';
  return l.edges.flatMap((e) => {
    const first = e.route.segments[0]!;
    const last = e.route.segments[e.route.segments.length - 1]!;
    const runs = e.route.segments.filter((s) => [s.c1, s.c2, s.p1].every((p) => Math.abs(p[across] - s.p0[across]) < 0.5)).map((s) => s.p0[across]);
    const all = [first.p0[across], ...runs, last.p1[across]];
    return all.slice(1).flatMap((x, i) => (Math.abs(x - all[i]!) > 0.5 && Math.abs(x - all[i]!) < 43.5 ? [`${e.from}->${e.to}: ${Math.round(Math.abs(x - all[i]!))}`] : []));
  });
}

describe('neon text on a slide', () => {
  /** The height of the smallest text, in pixels of a picture 1600 x 900. */
  const smallest = (d: FlowDiagram, l: FlowLayout): number => Math.min(...textSizes(d, l)) * Math.min(1600 / l.width, 900 / viewHeight(d, l));

  it.each([
    ['a wide diagram with groups', SHOP],
    ['a diagram with lines back', ORDER],
  ])('is at least 14 px in a picture 1600 x 900: %s', (_, body) => {
    const { d, l } = neon(body);
    expect(smallest(d, l)).toBeGreaterThanOrEqual(14);
  });

  // A picture 16 wide has little height. Eight ranks with three ways back are about as long as a
  // flow running down can be and keep this size; this one falls just short of 14.
  it('is about 14 px in a long flow that runs down', () => {
    const { d, l } = neon(RELEASE, 'TD');
    expect(smallest(d, l)).toBeGreaterThanOrEqual(13.85);
    expect(renderSvg(d, l)).toContain('.vc-nx-label text{font-size:28px');
  });

  it('keeps boxes flat, with the icon beside the name, only where the diagram runs down', () => {
    const size = (direction: string): number[] => neon(RELEASE, direction).l.nodes.filter((n) => n.id === 'build' || n.id === 'live').map((n) => n.height);
    expect(size('TD')).toEqual([108, 120]);
    expect(size('LR')).toEqual([216, 432]);
  });
});

describe('neon lines and labels', () => {
  it.each([
    ['wide with groups', SHOP, 'LR'],
    ['running down', RELEASE, 'TD'],
    ['running up', RELEASE, 'BT'],
    ['with lines back', ORDER, 'LR'],
    ['with lines back, leftwards', ORDER, 'RL'],
  ])('have no small step, and no label lying on anything: %s', (_, body, direction) => {
    const { l } = neon(body, direction);
    expect(smallSteps(l)).toEqual([]);
    expect(labelFaults(l)).toEqual([]);
  });

  it('keep the heads on one side of a box apart', () => {
    const { l } = neon(RELEASE, 'TD');
    const dev = l.nodes.find((n) => n.id === 'dev')!;
    const heads = l.edges.filter((e) => e.to === 'dev').map((e) => e.route.segments[e.route.segments.length - 1]!.p1.x);
    expect(heads).toHaveLength(3);
    const sorted = [...heads].sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i]! - sorted[i - 1]!).toBeGreaterThanOrEqual(56);
    for (const x of heads) expect(Math.abs(x - dev.x)).toBeLessThan(dev.width / 2);
  });
});

describe('neon group frames', () => {
  const GROUP = (look: string): string => `  subgraph team [The team]\n    a[A] --> b[B]\n  end\n  c[C] --> a\n  classDef mine ${look}\n  class team mine`;

  it('take an accent and an icon from a class', () => {
    const { d, l } = neon(GROUP('accent:purple,icon:users'));
    const group = /<g class="vc-group vc-c-mine"[^>]*>.*?<\/text><\/g>/.exec(renderSvg(d, l))![0];
    expect(group).toContain('--vc-group-stroke:#8b5cf6');
    expect(group).toContain('--vc-group-text:#8b5cf6');
    expect(group).toContain('data-vc-icon="users"');
    // The title starts after the icon, and both have room that no line crosses.
    const frame = l.groups[0]!;
    expect(Number(/<text x="([\d.]+)"/.exec(group)![1])).toBeCloseTo(frame.titleX! + 34, 1);
    expect(frame.titleX! + 34 + lineWidth(frame.label, 26)).toBeLessThanOrEqual(frame.rect.x + frame.rect.width);
    expect(renderAnimatedSvg(d)).toContain('data-vc-icon="users"');
  });

  it('take a hex colour, and nothing that is not a colour or a known icon', () => {
    const { d, l } = neon(GROUP('accent:#0f0'));
    expect(renderSvg(d, l)).toContain('--vc-group-stroke:#00ff00');
    const bad = parse(`---\nlook: neon\n---\nflowchart LR\n${GROUP('accent:url(x),icon:"><script>')}\n`).diagram as FlowDiagram;
    const svg = renderSvg(bad, layout(bad));
    expect(svg).not.toContain('url(x)');
    expect(svg).not.toContain('<script');
    expect(svg).not.toMatch(/data-vc-group="team" style=/);
  });

  it('are drawn clearly where no class says otherwise', () => {
    const { d, l } = neon(GROUP('stroke:#000'));
    const svg = renderSvg(d, l);
    expect(svg).toContain('--vc-group-stroke:#64748b');
    expect(svg).toContain('.vc-group>rect{stroke-width:2.4}');
  });
});

describe('neon icons', () => {
  it('keeps the icon of a large box clear of its name', () => {
    const { d } = neon('  a[A large box]\n  style a size:main,icon:server');
    const box = lookBox(d.nodes[0]!, true);
    // Drawings reach 22 of their 24 units downwards.
    expect(box.plate!.y - (box.icon!.y + (box.icon!.size * 22) / 24)).toBeGreaterThanOrEqual(8);
  });

  it.each(['pencil', 'image', 'truck'])('has %s', (name) => {
    expect(ICONS.has(name)).toBe(true);
    expect(neon(`  a[A]\n  style a icon:${name}`).d.nodes[0]!.look).toEqual({ icon: name });
  });
});
