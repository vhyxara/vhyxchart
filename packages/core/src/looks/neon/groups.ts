/**
 * Placement for `look: neon` diagrams that have groups. A frame is a rectangle
 * that spans the ranks of its members, so across the flow every other box and
 * line in those ranks must lie wholly before it or wholly after it.
 *
 * One order is chosen for everything across the flow, with the contents of each
 * group kept together. Every rule then has the form "b is at least this far
 * after a" and follows that order, so the rules can always be met. Within them,
 * boxes move as close as they can to the boxes they connect to.
 */
import type { FlowDiagram, FlowGroup } from '../../model.js';
import type { VNode } from '../../layout/layered.js';

export interface FrameRules {
  /** Space inside a frame around its contents. */
  pad: number;
  /** Height of the strip that holds the title, at the top of a frame. */
  title: number;
  /** Least space between a frame and a box, or another frame, outside it. */
  clear: number;
  /** The same for a line. */
  lineClear: number;
}

/** The groups that hold at least one box, and which ranks each spans. */
export interface Frames {
  groups: FlowGroup[];
  /** The group ids around something in group `id`, outermost first, `id` last. */
  path(id: string | undefined): readonly string[];
  /** The group directly around the group or box in group `id`, if any: `id` itself for a box. */
  parentOf(id: string): string | undefined;
  /** First and last rank of each group. */
  span: Map<string, [number, number]>;
}

export function framesOf(diagram: FlowDiagram, boxes: Iterable<VNode>): Frames {
  const parent = new Map(diagram.groups.map((g) => [g.id, g.parent]));
  const paths = new Map<string, readonly string[]>();
  const path = (id: string | undefined): readonly string[] => {
    if (id === undefined || !parent.has(id)) return [];
    let found = paths.get(id);
    if (!found) {
      // Set first, so that groups naming each other as parent cannot recurse for ever.
      paths.set(id, [id]);
      found = [...path(parent.get(id)).filter((x) => x !== id), id];
      paths.set(id, found);
    }
    return found;
  };
  const span = new Map<string, [number, number]>();
  for (const box of boxes) {
    if (box.dummy) continue;
    for (const id of path(box.group)) {
      const [from, to] = span.get(id) ?? [box.rank, box.rank];
      span.set(id, [Math.min(from, box.rank), Math.max(to, box.rank)]);
    }
  }
  const parentOf = (id: string): string | undefined => path(id)[path(id).length - 2];
  return { groups: diagram.groups.filter((g) => span.has(g.id)), path, parentOf, span };
}

/** A line between two long-line points or boxes belongs to the innermost group that holds both of its ends. */
export function assignLineGroups(frames: Frames, v: Map<string, VNode>, chains: Map<string, string[]>): void {
  for (const chain of chains.values()) {
    const a = frames.path(v.get(chain[0] as string)?.group);
    const b = frames.path(v.get(chain[chain.length - 1] as string)?.group);
    let shared = 0;
    while (shared < a.length && a[shared] === b[shared]) shared++;
    const group = a[shared - 1];
    for (const id of chain.slice(1, -1)) {
      const point = v.get(id) as VNode;
      if (group === undefined) delete point.group;
      else point.group = group;
    }
  }
}

/**
 * Room the frames need along the flow in each gap between ranks: `ends[r]` just
 * after rank `r`, `starts[r]` just before rank `r + 1`. Frames that end or start
 * together nest, so their room adds up. `lead` is extra room on a frame's left
 * side, for a title in a sideways flow.
 */
export function frameRoom(frames: Frames, ranks: number, rules: FrameRules, horizontal: boolean, flipped: boolean, lead: ReadonlyMap<string, number>): { ends: number[]; starts: number[] } {
  const room = (rank: number, side: 0 | 1): number => {
    // Running top to bottom, the title strip is on the side of the frame that is drawn higher.
    // Running sideways, the left side is where a frame starts, or where it ends when the flow runs leftwards.
    const higher = !horizontal && side === (flipped ? 1 : 0);
    const left = horizontal && side === (flipped ? 1 : 0);
    const own = (id: string): number => rules.pad + (higher ? rules.title : 0) + (left ? (lead.get(id) ?? 0) : 0);
    const here = frames.groups.filter((g) => frames.span.get(g.id)![side] === rank);
    return Math.max(0, ...here.map((g) => here.filter((outer) => frames.path(g.id).includes(outer.id)).reduce((sum, outer) => sum + own(outer.id), 0)));
  };
  return {
    ends: Array.from({ length: ranks }, (_, r) => room(r, 1)),
    starts: Array.from({ length: ranks }, (_, r) => room(r + 1, 0)),
  };
}

/** The innermost group around a box whose group is `id`. */
export function innermost(frames: Frames, id: string | undefined): string | undefined {
  const path = frames.path(id);
  return path[path.length - 1];
}

interface Rule {
  from: number;
  to: number;
  least: number;
}

interface Link {
  a: number;
  b: number;
  weight: number;
}

/**
 * Moves values toward making linked values equal, never breaking a rule
 * `value[to] >= value[from] + least`. The rules must be free of circles.
 * Single values move first, then everything held together by rules that are
 * exactly met, so that a stack of touching boxes can move as one.
 */
function settle(count: number, rules: Rule[], links: Link[], blocks: number[][]): number[] {
  const into: Rule[][] = Array.from({ length: count }, () => []);
  const out: Rule[][] = Array.from({ length: count }, () => []);
  for (const rule of rules) {
    into[rule.to]!.push(rule);
    out[rule.from]!.push(rule);
  }
  const linked: Link[][] = Array.from({ length: count }, () => []);
  for (const link of links) {
    linked[link.a]!.push(link);
    linked[link.b]!.push(link);
  }

  // Start at the lowest places that meet every rule.
  const at = new Array<number>(count).fill(0);
  const waiting = into.map((r) => r.length);
  const ready = waiting.map((n, i) => (n === 0 ? i : -1)).filter((i) => i >= 0);
  for (let next = 0; next < ready.length; next++) {
    const i = ready[next]!;
    for (const rule of out[i]!) {
      at[rule.to] = Math.max(at[rule.to]!, at[i]! + rule.least);
      if (--waiting[rule.to]! === 0) ready.push(rule.to);
    }
  }

  const inside = new Array<number>(count).fill(-1);
  /** Moves a set of values together, as far as is wanted and the rules to the rest allow. */
  const shift = (members: number[], mark: number): number => {
    for (const i of members) inside[i] = mark;
    let pull = 0;
    let weight = 0;
    let down = -Infinity;
    let up = Infinity;
    for (const i of members) {
      for (const link of linked[i]!) {
        const other = link.a === i ? link.b : link.a;
        if (inside[other] === mark) continue;
        pull += link.weight * (at[other]! - at[i]!);
        weight += link.weight;
      }
      for (const rule of into[i]!) if (inside[rule.from] !== mark) down = Math.max(down, at[rule.from]! + rule.least - at[i]!);
      for (const rule of out[i]!) if (inside[rule.to] !== mark) up = Math.min(up, at[rule.to]! - rule.least - at[i]!);
    }
    if (weight === 0) return 0;
    const by = Math.max(Math.min(0, down), Math.min(Math.max(0, up), pull / weight));
    for (const i of members) at[i] = at[i]! + by;
    return Math.abs(by);
  };

  let mark = 0;
  for (let pass = 0; pass < 200; pass++) {
    let moved = 0;
    const order = Array.from({ length: count }, (_, i) => (pass % 2 === 0 ? i : count - 1 - i));
    for (const i of order) moved = Math.max(moved, shift([i], mark++));
    const seen = new Array<boolean>(count).fill(false);
    for (const first of order) {
      if (seen[first]) continue;
      seen[first] = true;
      const together = [first];
      for (let next = 0; next < together.length; next++) {
        const i = together[next]!;
        for (const rule of [...into[i]!, ...out[i]!]) {
          const other = rule.from === i ? rule.to : rule.from;
          if (!seen[other] && at[rule.to]! - at[rule.from]! - rule.least < 0.01) {
            seen[other] = true;
            together.push(other);
          }
        }
      }
      if (together.length > 1) moved = Math.max(moved, shift(together, mark++));
    }
    for (const block of blocks) moved = Math.max(moved, shift(block, mark++));
    if (moved < 0.05) break;
  }
  return at;
}

/**
 * Makes each pair in `pairs` one value, so that the two are exactly level. A
 * pair is left as it is when the rules put one of them past the other. Returns,
 * for every value, the one that now stands for it.
 */
function holdLevel(count: number, rules: Rule[], pairs: ReadonlyArray<readonly [number, number]>): number[] {
  const stand = Array.from({ length: count }, (_, i) => i);
  const of = (i: number): number => (stand[i] === i ? i : (stand[i] = of(stand[i]!)));
  const members = stand.map((i) => [i]);
  const out: Rule[][] = stand.map(() => []);
  for (const rule of rules) out[rule.from]!.push(rule);
  /** Whether the rules put `to` after `from`, directly or through others. */
  const leads = (from: number, to: number): boolean => {
    const seen = new Set([from]);
    const waiting = [from];
    while (waiting.length > 0) {
      for (const member of members[waiting.pop()!]!) {
        for (const rule of out[member]!) {
          const next = of(rule.to);
          if (next === to) return true;
          if (!seen.has(next)) {
            seen.add(next);
            waiting.push(next);
          }
        }
      }
    }
    return false;
  };
  for (const [a, b] of pairs) {
    const x = of(a);
    const y = of(b);
    if (x === y || leads(x, y) || leads(y, x)) continue;
    stand[y] = x;
    members[x]!.push(...members[y]!);
  }
  return stand.map((_, i) => of(i));
}

/**
 * A long line has a point in every rank it passes, and each may be pushed a
 * little differently, leaving tiny steps. Neighbouring points that differ by
 * less than `step` are put in one place, where every rule allows one.
 */
export function straightenLongLines(at: number[], rules: ReadonlyArray<{ from: number; to: number; least: number }>, lines: number[][], step: number): void {
  const touching: Array<Array<(typeof rules)[number]>> = at.map(() => []);
  for (const rule of rules) {
    touching[rule.from]!.push(rule);
    touching[rule.to]!.push(rule);
  }
  /** Puts all of `points` at one place near `wish`, if the rules to everything else allow it. */
  const join = (points: number[], wish: number): boolean => {
    const together = new Set(points);
    let least = -Infinity;
    let most = Infinity;
    for (const i of points) {
      for (const rule of touching[i]!) {
        if (rule.to === i && !together.has(rule.from)) least = Math.max(least, at[rule.from]! + rule.least);
        if (rule.from === i && !together.has(rule.to)) most = Math.min(most, at[rule.to]! - rule.least);
      }
    }
    if (least > most + 0.01) return false;
    const place = Math.max(least, Math.min(most, wish));
    for (const i of points) at[i] = place;
    return true;
  };
  for (const points of lines) {
    let run: number[] = [];
    for (const i of points) {
      const previous = run[run.length - 1];
      const near = previous !== undefined && Math.abs(at[i]! - at[previous]!) < step;
      // The point furthest from the frames sets the place, when the others can follow.
      if (near && (join([...run, i], at[i]!) || join([...run, i], at[previous]!))) run.push(i);
      else run = [i];
    }
  }
}

export interface Placement {
  layers: VNode[][];
  chains: Map<string, string[]>;
  frames: Frames;
  rules: FrameRules;
  horizontal: boolean;
  /** Least distance between the centres of two neighbours in one rank. */
  apart: (a: VNode, b: VNode) => number;
  /** Steps of a long line smaller than this are taken out where the rules allow. */
  straight: number;
  /** Boxes with a line to themselves, which bulges past the side that comes later. */
  looped: ReadonlySet<string>;
  loopRoom: number;
  /** Width of each group's title. */
  titleWidth: ReadonlyMap<string, number>;
  /** Extra room before a group's contents, where its title would not fit elsewhere. */
  titleColumn: ReadonlyMap<string, number>;
  /** Pairs of boxes on the main flow that should be level. */
  level: ReadonlyArray<readonly [string, string]>;
  /** Pairs of boxes to hold exactly level, where the frames allow it: their line is straight without frames. */
  keep: ReadonlyArray<readonly [string, string]>;
}

/** How strongly each kind of connection asks for its ends to be level. */
const PULL = { box: 1, long: 6, intoGroup: 0.25, level: 5, compact: 0.04 } as const;

/**
 * Places every box and long-line point across the flow, using the positions they
 * have now as what they would like. Sets `x`, reorders each rank, and returns
 * where each frame lies across the flow.
 */
export function placeGroups(input: Placement): Map<string, { low: number; high: number }> {
  const { layers, chains, frames, rules, horizontal } = input;
  const all = layers.flat();
  const index = new Map(all.map((n, i) => [n.id, i]));
  const wish = all.map((n) => n.x);

  // ── One order across the flow, each group's contents together ──
  const contents = new Map<string, number[]>(frames.groups.map((g) => [g.id, []]));
  all.forEach((n, i) => {
    for (const id of frames.path(n.group)) contents.get(id)?.push(i);
  });
  const mean = (items: number[]): number => items.reduce((s, i) => s + wish[i]!, 0) / items.length;
  const ordered = (holder: string | undefined): number[] => {
    const boxes = all
      .map((n, i) => ({ n, i }))
      .filter(({ n }) => innermost(frames, n.group) === holder)
      .map(({ i }) => ({ at: wish[i]!, first: i, run: () => [i] }));
    const inner = frames.groups
      .filter((g) => frames.parentOf(g.id) === holder)
      .map((g) => ({ at: mean(contents.get(g.id)!), first: contents.get(g.id)![0]!, run: () => ordered(g.id) }));
    return [...boxes, ...inner].sort((a, b) => a.at - b.at || a.first - b.first).flatMap((item) => item.run());
  };
  const place = new Array<number>(all.length);
  ordered(undefined).forEach((i, position) => (place[i] = position));
  for (const layer of layers) layer.sort((a, b) => place[index.get(a.id)!]! - place[index.get(b.id)!]!);

  // ── Rules ────────────────────────────────────────────────
  const low = new Map(frames.groups.map((g, k) => [g.id, all.length + k * 2]));
  const high = new Map(frames.groups.map((g, k) => [g.id, all.length + k * 2 + 1]));
  const half = (i: number): number => all[i]!.w / 2;
  const must: Rule[] = [];
  const after = (from: number, to: number, least: number): number => must.push({ from, to, least });

  for (const layer of layers) {
    for (let k = 1; k < layer.length; k++) {
      const a = layer[k - 1]!;
      const b = layer[k]!;
      after(index.get(a.id)!, index.get(b.id)!, input.apart(a, b));
    }
  }
  // The title strip lies across the flow only when the flow runs sideways.
  const before = (id: string): number => rules.pad + (horizontal ? rules.title : 0) + (input.titleColumn.get(id) ?? 0);
  all.forEach((n, i) => {
    const holder = innermost(frames, n.group);
    if (holder === undefined) return;
    after(low.get(holder)!, i, before(holder) + half(i));
    after(i, high.get(holder)!, half(i) + Math.max(rules.pad, input.looped.has(n.id) ? input.loopRoom : 0));
  });
  for (const g of frames.groups) {
    const lo = low.get(g.id)!;
    const hi = high.get(g.id)!;
    after(lo, hi, horizontal ? 0 : input.titleWidth.get(g.id)! + rules.pad * 2);
    const outer = frames.parentOf(g.id);
    if (outer !== undefined) {
      after(low.get(outer)!, lo, before(outer));
      after(hi, high.get(outer)!, rules.pad);
    }
    const mine = new Set(contents.get(g.id));
    const [from, to] = frames.span.get(g.id)!;
    const head = Math.min(...contents.get(g.id)!.map((i) => place[i]!));
    all.forEach((n, i) => {
      if (mine.has(i) || n.rank < from || n.rank > to) return;
      const clear = (n.dummy ? rules.lineClear : rules.clear) + half(i);
      // A line from a box to itself bulges towards what comes after the box.
      if (place[i]! < head) after(i, lo, clear + (input.looped.has(n.id) ? input.loopRoom : 0));
      else after(hi, i, clear);
    });
    for (const other of frames.groups) {
      if (frames.path(other.id).includes(g.id) || frames.path(g.id).includes(other.id)) continue;
      const [start, end] = frames.span.get(other.id)!;
      if (start > to || end < from) continue;
      if (head < Math.min(...contents.get(other.id)!.map((i) => place[i]!))) after(hi, low.get(other.id)!, rules.clear);
    }
  }

  // ── What each thing would like ───────────────────────────
  const links: Link[] = [];
  for (const chain of chains.values()) {
    for (let k = 1; k < chain.length; k++) {
      const a = index.get(chain[k - 1]!)!;
      const b = index.get(chain[k]!)!;
      const sameHolder = frames.path(all[a]!.group).join() === frames.path(all[b]!.group).join();
      const weight = all[a]!.dummy && all[b]!.dummy ? PULL.long : sameHolder ? PULL.box : PULL.intoGroup;
      links.push({ a, b, weight });
    }
  }
  for (const [a, b] of input.level) links.push({ a: index.get(a)!, b: index.get(b)!, weight: PULL.level });
  for (const g of frames.groups) links.push({ a: low.get(g.id)!, b: high.get(g.id)!, weight: PULL.compact });

  const blocks = frames.groups.map((g) => [
    ...contents.get(g.id)!,
    ...frames.groups.filter((inner) => frames.path(inner.id).includes(g.id)).flatMap((inner) => [low.get(inner.id)!, high.get(inner.id)!]),
  ]);
  const count = all.length + frames.groups.length * 2;
  // Straight lines first, then the main row, each exactly level where the frames allow it.
  const one = holdLevel(count, must, [...input.keep, ...input.level].map(([a, b]) => [index.get(a)!, index.get(b)!] as const));
  const settled = settle(
    count,
    must.map((r) => ({ ...r, from: one[r.from]!, to: one[r.to]! })),
    links.map((l) => ({ ...l, a: one[l.a]!, b: one[l.b]! })),
    blocks.map((block) => [...new Set(block.map((i) => one[i]!))]),
  );
  const at = one.map((i) => settled[i]!);
  straightenLongLines(at, must, [...chains.values()].map((chain) => chain.slice(1, -1).map((id) => index.get(id)!)), input.straight);

  const middle = (Math.min(...all.map((_, i) => at[i]!)) + Math.max(...all.map((_, i) => at[i]!))) / 2;
  all.forEach((n, i) => (n.x = at[i]! - middle));
  return new Map(frames.groups.map((g) => [g.id, { low: at[low.get(g.id)!]! - middle, high: at[high.get(g.id)!]! - middle }]));
}

/**
 * What should be level along the main flow, the longest run through the diagram:
 * its boxes outside every group with each other, and, where it enters a group,
 * the first box inside with the last one before. Where it leaves a group it is
 * free to come back to the level it had.
 */
export function mainFlow(order: readonly string[], next: ReadonlyArray<{ from: string; to: string }>, grouped: (id: string) => boolean): Array<[string, string]> {
  const out = new Map<string, string[]>();
  for (const e of next) out.set(e.from, [...(out.get(e.from) ?? []), e.to]);
  const length = new Map<string, number>();
  const via = new Map<string, string>();
  // `order` is topological, so walking it backwards sees every successor first.
  for (const id of [...order].reverse()) {
    let best = 0;
    for (const to of out.get(id) ?? []) {
      if ((length.get(to) ?? 0) > best) {
        best = length.get(to)!;
        via.set(id, to);
      }
    }
    length.set(id, best + 1);
  }
  let from: string | undefined;
  for (const id of order) if (from === undefined || length.get(id)! > length.get(from)!) from = id;
  const level: Array<[string, string]> = [];
  let outside: string | undefined;
  let previous: string | undefined;
  for (let id = from; id !== undefined; id = via.get(id)) {
    if (!grouped(id)) {
      if (outside !== undefined) level.push([outside, id]);
      outside = id;
    } else if (previous !== undefined && !grouped(previous)) {
      level.push([previous, id]);
    }
    previous = id;
  }
  return level;
}
