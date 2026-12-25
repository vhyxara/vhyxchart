/**
 * Groups in the neon look: a frame holds only its own boxes, frames do not lie on
 * each other, and no line passes through a box or over a title. Checked here from
 * the finished layout alone, on small files and on generated ones.
 */
import { describe, expect, it } from 'vitest';
import { parse, layout, renderSvg, renderAnimatedSvg, lineWidth, ChartErrorCode } from '../src/index.js';
import { sampleRoute } from '../src/layout/geometry.js';
import type { FlowDiagram, FlowLayout, LaidOutGroup, LaidOutNode, Point, Rect } from '../src/index.js';
import { neon as neonLook, registerLook } from '../src/neon.js';

registerLook(neonLook);

const lay = (text: string): { d: FlowDiagram; l: FlowLayout } => {
  const { diagram, diagnostics } = parse(text);
  expect(diagnostics.filter((x) => x.severity === 'error')).toEqual([]);
  return { d: diagram as FlowDiagram, l: layout(diagram) as FlowLayout };
};
const neon = (body: string, direction = 'LR'): { d: FlowDiagram; l: FlowLayout } => lay(`---\nlook: neon\n---\nflowchart ${direction}\n${body}\n`);

// ── The rules, measured ──────────────────────────────────
const overlap = (a: Rect, b: Rect): boolean => a.x + 0.5 < b.x + b.width && b.x + 0.5 < a.x + a.width && a.y + 0.5 < b.y + b.height && b.y + 0.5 < a.y + a.height;
const boxOf = (n: LaidOutNode): Rect => ({ x: n.x - n.width / 2, y: n.y - n.height / 2, width: n.width, height: n.height });
const titleOf = (g: LaidOutGroup): Rect => ({ x: g.titleX ?? g.rect.x + 20, y: g.rect.y + 24 - 11, width: lineWidth(g.label, 22), height: 22 });
const within = (inner: Rect, outer: Rect): boolean => inner.x >= outer.x - 0.5 && inner.y >= outer.y - 0.5 && inner.x + inner.width <= outer.x + outer.width + 0.5 && inner.y + inner.height <= outer.y + outer.height + 0.5;

/** Whether group `outer` is group `inner` or holds it. */
function holds(d: FlowDiagram, outer: string, inner: string | undefined): boolean {
  for (let id = inner; id !== undefined; id = d.groups.find((g) => g.id === id)?.parent) if (id === outer) return true;
  return false;
}

function pointsOn(l: FlowLayout, i: number): Point[] {
  return l.edges[i]!.route.segments.flatMap((segment) => sampleRoute({ segments: [segment] }, 96).points);
}

/** Whether two drawn lines cross each other. */
function meet(a: Point[], b: Point[]): boolean {
  const side = (p: Point, q: Point, r: Point): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return a.some((p, i) => i > 0 && b.some((r, k) => k > 0 && side(a[i - 1]!, p, b[k - 1]!) * side(a[i - 1]!, p, r) < 0 && side(b[k - 1]!, r, a[i - 1]!) * side(b[k - 1]!, r, p) < 0));
}

function broken(d: FlowDiagram, l: FlowLayout): string[] {
  const out: string[] = [];
  const numbers = [l.width, l.height, ...l.nodes.flatMap((n) => [n.x, n.y]), ...l.groups.flatMap((g) => [g.rect.x, g.rect.y, g.rect.width, g.rect.height])];
  if (!numbers.every(Number.isFinite)) out.push('a place that is not a number');
  for (const g of l.groups) {
    for (const n of l.nodes) {
      const member = holds(d, g.id, n.node.group);
      if (member && !within(boxOf(n), g.rect)) out.push(`box ${n.id} is outside its frame ${g.id}`);
      if (!member && overlap(boxOf(n), g.rect)) out.push(`box ${n.id} lies on frame ${g.id}`);
      if (overlap(boxOf(n), titleOf(g))) out.push(`box ${n.id} lies on the title of ${g.id}`);
    }
    if (!within(titleOf(g), g.rect)) out.push(`the title of ${g.id} leaves its frame`);
    for (const other of l.groups) {
      if (other.id === g.id) continue;
      const inner = d.groups.find((x) => x.id === other.id)?.parent;
      if (holds(d, g.id, inner)) {
        if (!within(other.rect, g.rect)) out.push(`frame ${other.id} is outside its outer frame ${g.id}`);
        if (overlap(other.rect, titleOf(g))) out.push(`frame ${other.id} lies on the title of ${g.id}`);
      } else if (!holds(d, other.id, d.groups.find((x) => x.id === g.id)?.parent) && g.id < other.id && overlap(g.rect, other.rect)) {
        out.push(`frames ${g.id} and ${other.id} lie on each other`);
      }
    }
  }
  l.edges.forEach((e, i) => {
    if (e.edge.stroke === 'invisible') return;
    const points = pointsOn(l, i);
    for (const n of l.nodes) {
      if (n.id === e.from || n.id === e.to) continue;
      const r = boxOf(n);
      if (points.some((p) => p.x > r.x + 2 && p.x < r.x + r.width - 2 && p.y > r.y + 2 && p.y < r.y + r.height - 2)) out.push(`line ${e.id} passes through box ${n.id}`);
    }
    for (const g of l.groups) {
      const r = titleOf(g);
      if (points.some((p) => p.x > r.x && p.x < r.x + r.width && p.y > r.y && p.y < r.y + r.height)) out.push(`line ${e.id} crosses the title of ${g.id}`);
    }
  });
  return out;
}

// ── Generated files ──────────────────────────────────────
const SEED = Number(process.env['GROUP_SEED'] ?? 20261130);
const RUNS = Number(process.env['GROUP_RUNS'] ?? 400);

function randomFrom(seed: number): (a: number, b: number) => number {
  let s = seed >>> 0;
  return (a, b) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return a + Math.floor((s / 2 ** 32) * (b - a + 1));
  };
}

const TITLES = ['A', 'Data', 'Services', 'Engine - open source', 'A rather long group title that goes on'];

function generate(int: (a: number, b: number) => number, direction: string): string {
  const count = int(3, 14);
  const ids = Array.from({ length: count }, (_, i) => `n${i}`);
  // Up to four groups, each inside an earlier one or at the top, at most three deep.
  const groups: Array<{ id: string; parent: number; depth: number }> = [];
  for (let g = int(1, 4); g > 0; g--) {
    const parent = groups.length > 0 && int(0, 1) === 0 ? int(0, groups.length - 1) : -1;
    const depth = parent < 0 ? 1 : groups[parent]!.depth + 1;
    groups.push({ id: `g${groups.length}`, parent: depth > 3 ? -1 : parent, depth: depth > 3 ? 1 : depth });
  }
  const home = ids.map(() => int(-2, groups.length - 1));
  const declare = (i: number): string => {
    const shape = [`[Box ${i}]`, `[Box ${i}]`, `[Box ${i}]`, `[A much longer name for box ${i}]`, `{Is ${i}?}`, `((${i}))`, `[(Store ${i})]`][int(0, 6)]!;
    return `${ids[i]}${shape}`;
  };
  const lines = ['---', 'look: neon', '---', `flowchart ${direction}`];
  const write = (parent: number, indent: string): void => {
    ids.forEach((_, i) => {
      if (Math.max(-1, home[i]!) === parent) lines.push(`${indent}${declare(i)}`);
    });
    groups.forEach((g, k) => {
      if (g.parent !== parent) return;
      lines.push(`${indent}subgraph ${g.id} [${TITLES[int(0, TITLES.length - 1)]}]`);
      write(k, `${indent}  `);
      lines.push(`${indent}end`);
    });
  };
  write(-1, '  ');
  const arrow = (): string => ['-->', '-->', '-->', '-.->', '==>', '~~~', '---', '<-->'][int(0, 7)]!;
  const label = (): string => (int(0, 4) === 0 ? ['|no|', '|a longer label here|'][int(0, 1)]! : '');
  for (let i = 1; i < count; i++) if (int(0, 8) > 0) lines.push(`  ${ids[int(0, i - 1)]} ${arrow()}${label()} ${ids[i]}`);
  for (let k = int(0, 4); k > 0; k--) lines.push(`  ${ids[int(0, count - 1)]} ${arrow()}${label()} ${ids[int(0, count - 1)]}`);
  for (let i = 0; i < count; i++) if (int(0, 7) === 0) lines.push(`  style ${ids[i]} icon:user,size:${['main', 'small', 'normal'][int(0, 2)]}`);
  return `${lines.join('\n')}\n`;
}

describe('groups in the neon look', () => {
  it.each(['LR', 'RL', 'TD', 'BT'])(`keep every rule on ${RUNS} generated files, %s (seed ${SEED})`, (direction) => {
    const int = randomFrom(SEED + direction.charCodeAt(0) * 31 + direction.charCodeAt(1));
    const failures: string[] = [];
    for (let run = 0; run < RUNS; run++) {
      const text = generate(int, direction);
      const { d, l } = lay(text);
      const found = broken(d, l);
      if (found.length > 0) failures.push(`run ${run}: ${[...new Set(found)].join('; ')}\n${text}`);
    }
    expect(failures.length, `seed ${SEED}, ${failures.length} files:\n${failures.slice(0, 3).join('\n')}`).toBe(0);
  }, 120_000);

  it('draw the same file the same way every time', () => {
    const int = randomFrom(SEED);
    for (let run = 0; run < 40; run++) {
      const text = generate(int, ['LR', 'TD'][run % 2]!);
      expect(JSON.stringify(lay(text).l)).toBe(JSON.stringify(lay(text).l));
    }
  });

  // A box in a neighbouring column used to sit inside a frame, and two frames on each other.
  const SHOP = `  user[User] --> gate[Gateway]
  subgraph services [Services]
    gate
    cart[Cart]
    pay[Pay]
    stock[Stock]
  end
  subgraph data [Data]
    carts[Carts]
    ledger[Ledger]
  end
  gate --> cart
  gate --> pay
  cart --> carts
  pay --> ledger
  pay --> stock
  pay --> bank[Bank]
  ledger --> bus[Bus]
  bus --> mail[Mail]
  classDef part size:small
  class cart,pay,stock,carts,ledger part`;

  it.each(['LR', 'RL', 'TD', 'BT'])('keep frames apart where columns are shared, %s', (direction) => {
    const { d, l } = neon(SHOP, direction);
    expect(broken(d, l)).toEqual([]);
  });

  it('keep the main flow level where the frames leave room', () => {
    const { l } = neon(SHOP);
    const y = (id: string): number => l.nodes.find((n) => n.id === id)!.y;
    // Where the main flow enters a frame, and where it comes out again. A box is 216 units high.
    expect(Math.abs(y('gate') - y('user'))).toBeLessThan(20);
    expect(Math.abs(y('bus') - y('user'))).toBeLessThan(40);
  });

  // Pay and Stock share a frame. Stock gave way to Bank, which is below it and outside the
  // frame, half way, and its line then climbed across the line from Pay to the other frame.
  // The colours matter: without them the three lines out of Pay would run as one.
  const LEVEL = `  user[User] --> cache[Edge cache]
  cache --> site[Site]
  subgraph services [Services]
    gate[Gate]
    list[List]
    cart[Cart]
    pay[Pay]
    stock[Stock]
  end
  subgraph data [Data]
    goods[Goods]
    carts[Carts]
    ledger[Ledger]
  end
  site --> gate
  gate --> list
  gate --> cart
  gate --> pay
  list --> goods
  cart --> carts
  pay --> ledger
  pay --> stock
  pay --> bank[Bank]
  ledger --> bus[Bus]
  bus --> mail[Mail]
  bus --> stats[Stats]
  classDef part size:small,accent:blue
  class list,cart,pay,stock part
  classDef store size:small,accent:green
  class goods,carts,ledger store
  style gate accent:purple
  style bank accent:orange
  style bus accent:orange`;

  // Sideways only: running down, this line has a bend with or without frames.
  it.each(['LR', 'RL'])('keep a straight line inside a frame straight, and free of crossings, %s', (direction) => {
    const { d, l } = neon(LEVEL, direction);
    const place = (id: string): number => l.nodes.find((n) => n.id === id)![l.horizontal ? 'y' : 'x'];
    expect(Math.abs(place('stock') - place('pay'))).toBeLessThan(0.5);
    const from = (id: string): Point[] => pointsOn(l, l.edges.findIndex((e) => e.from === 'pay' && e.to === id));
    expect(meet(from('stock'), from('ledger'))).toBe(false);
    expect(broken(d, l)).toEqual([]);
  });

  // The boxes outside every group, and the box where the row enters one, had drifted apart by a few units.
  it.each(['LR', 'RL'])('keep the main row exactly level where the frames leave room, %s', (direction) => {
    const { l } = neon(LEVEL, direction);
    const rows = ['user', 'cache', 'site', 'gate', 'bus'].map((id) => l.nodes.find((n) => n.id === id)!.y);
    expect(Math.max(...rows) - Math.min(...rows)).toBeLessThan(0.5);
  });

  it('give a title a clear spot when lines enter a frame from above', () => {
    const body = '  a --> c\n  b --> d\n  x --> e\n  subgraph g [A rather long group title that goes on]\n    c\n    d\n    e\n  end\n  scenario s\n    a -> c';
    for (const direction of ['TD', 'BT', 'LR', 'RL']) {
      const { d, l } = neon(body, direction);
      expect(broken(d, l)).toEqual([]);
      const title = `<text x="${Math.round(l.groups[0]!.titleX! * 100) / 100}" y="${Math.round((l.groups[0]!.rect.y + 24) * 100) / 100}">`;
      expect(renderSvg(d, l)).toContain(title);
      // The animated export, and so the player, draw from the same layout.
      expect(renderAnimatedSvg(d)).toContain(title);
    }
  });

  // "Move up / move down" depends on this: the order of two arrow lines decides the order of their ends.
  it.each(['LR', 'TD'])('swap two branches when their lines are swapped and no group holds either end, %s', (direction) => {
    const int = randomFrom(SEED + 5);
    let swapped = 0;
    let held = 0;
    for (let run = 0; run < 300; run++) {
      const kids = ['a', 'b', 'c', 'd', 'e', 'f'];
      // `a` and `b` stand on their own or alone in a group; the others share two more groups.
      const alone = ['a', 'b'].filter(() => int(0, 2) === 0);
      const shared: string[][] = [[], []];
      for (const k of kids.slice(2)) {
        const group = int(0, 2);
        if (group < 2) shared[group]!.push(k);
      }
      const groups = [...alone.map((k) => [k]), ...shared.filter((m) => m.length > 0)];
      const links = [3, 4, 5].map((i) => `  ${kids[int(0, 2)]} --> ${kids[i]}`);
      const file = (first: string, second: string, grouped: boolean): string =>
        [`  root --> ${first}`, `  root --> ${second}`, '  root --> c', ...links, ...(grouped ? groups.flatMap((m, g) => [`  subgraph g${g}`, ...m.map((k) => `    ${k}`), '  end']) : [])].join('\n');
      const side = (body: string): number => {
        const { l } = neon(body, direction);
        const at = (id: string): number => l.nodes.find((n) => n.id === id)![l.horizontal ? 'y' : 'x'];
        return Math.sign(at('a') - at('b'));
      };
      if (side(file('a', 'b', false)) === side(file('b', 'a', false))) continue;
      expect(side(file('a', 'b', true)), file('a', 'b', true)).not.toBe(side(file('b', 'a', true)));
      swapped++;
      if (groups.length > 0) held++;
    }
    expect(swapped).toBeGreaterThan(150);
    expect(held).toBeGreaterThan(100);
  });

  it('keep every rule, either way round, when a group holds one of two swapped branches', () => {
    // `b` shares a group with `c`, so it cannot move away from `c` on its own.
    const file = (first: string, second: string): string => `  root --> ${first}\n  root --> ${second}\n  root --> c\n  subgraph g\n    b\n    c\n  end`;
    for (const text of [file('a', 'b'), file('b', 'a')]) {
      const { d, l } = neon(text);
      expect(broken(d, l)).toEqual([]);
    }
  });

  it('leave files without groups, and standard files, without frame settings', () => {
    expect(neon('  a --> b').l.groups).toEqual([]);
    const standard = lay('flowchart LR\n  subgraph g [G]\n    a --> b\n  end\n').l;
    expect(standard.groups[0]).not.toHaveProperty('titleX');
  });

  it('do not fail on empty groups, groups of groups, or a group of one box with a line to itself', () => {
    for (const body of ['  subgraph e [Empty]\n  end\n  a --> b', '  subgraph o [Outer]\n    subgraph i [Inner]\n      a\n    end\n  end\n  b --> a', '  subgraph g [G]\n    a --> a\n  end\n  b --> c', '  subgraph g [G]\n  end']) {
      for (const direction of ['LR', 'TD']) {
        const { d, l } = neon(body, direction);
        expect(broken(d, l)).toEqual([]);
      }
    }
    expect(parse('---\nlook: neon\n---\nflowchart LR\n  subgraph g\n    a\n').diagnostics.some((x) => x.code === ChartErrorCode.UNEXPECTED_END)).toBe(false);
  });
});
