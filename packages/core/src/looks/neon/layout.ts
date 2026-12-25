/**
 * Placement and line routing for `look: neon`. Ranking and ordering come from
 * the standard layered layout; this module places boxes with the neon gaps and
 * draws straight lines with rounded right-angle corners. Edges that look the
 * same and share an end run along one trunk. With groups, `neon-groups.ts` then
 * places everything so that each frame holds only its own.
 */
import type { FlowDiagram, FlowEdge, NodeShape } from '../../model.js';
import { groupLook, neonColor } from '../../icons/values.js';
import { pointAt, roundedRoute, routeToPath, trimEnd, type Point, type Rect, type Route } from '../../layout/geometry.js';
import { isotonic } from '../../layout/isotonic.js';
import type { VNode } from '../../layout/layered.js';
import { isBoxShape, lookBox, NEON_SIZES } from '../../layout/look-box.js';
import { assignLineGroups, frameRoom, framesOf, mainFlow, placeGroups, straightenLongLines, type Frames } from './groups.js';
import { frameRects, titleSpot, TITLE_SIDE } from './frames.js';
import { lineWidth, measure } from '../../layout/text.js';
import type { FlowLayout, LaidOutEdge, LaidOutNode } from '../../layout/types.js';

/** Layout numbers, taken from a reference drawing 1672 units wide. */
export const NEON = {
  titleHeight: 64,
  /** Where in its gap a shared line into one box bends, and one out of a box. */
  fanInBend: 0.45,
  fanOutBend: 0.4,
  /** Gap between boxes of one rank. */
  boxGap: 66,
  smallGap: 28,
  corner: 22,
  /** Space between a box and the tip of an arrow, and the arrow head's length. */
  arrowGap: 14,
  arrowLength: 24,
  /** Line left straight at an end with a head: the gap, the head, and a little line seen behind it. */
  headLine: 44,
  /** Least radius of a corner; a bend keeps this far from a box, and this much past \`headLine\` from a head. */
  tightest: 10,
  /** Lines closer to level than this are made straight where there is room. */
  straighten: 40,
  groupPad: 20,
  groupLabel: 40,
  /** Least space between a frame and a box, or another frame, outside it; and a line. */
  groupClear: 36,
  groupLineClear: 16,
} as const;

/**
 * Sizes that depend on the direction: one set for diagrams that run sideways and
 * one for those that run down, where height is short in a wide picture. `text` is
 * the size of line labels, story labels, notes and group titles, chosen so that a
 * picture 1600 x 900 keeps it at 14 px or more. `rankGap` is the least gap between
 * ranks, `fanInGap` and `fanOutGap` the gap where a shared line bends, and the
 * last two the room a gap needs beside a line label.
 */
export const neonSpace = (horizontal: boolean) =>
  horizontal
    ? ({ text: 26, margin: 40, rankGap: 90, fanInGap: 176, fanOutGap: 124, bentLabel: 90, plainLabel: 90 } as const)
    : ({ text: 28, margin: 48, rankGap: 64, fanInGap: 120, fanOutGap: 90, bentLabel: 24, plainLabel: 50 } as const);

/** Standard shapes are drawn this much larger, to match the neon text. */
const SHAPE_SCALE = NEON_SIZES.normal.font / 14;

/** Size of a node on the neon canvas. `standard` is its size in the standard drawing. */
export function neonNodeSize(node: LaidOutNode['node'], standard: () => { width: number; height: number; lines: string[] }, horizontal: boolean): { width: number; height: number; lines: string[] } {
  if (isBoxShape(node.shape)) {
    const b = lookBox(node, true, 0, !horizontal);
    return { width: b.width, height: b.height, lines: b.lines };
  }
  const s = standard();
  const height = Math.round(s.height * SHAPE_SCALE);
  // A decision box is flatter where the diagram runs down.
  return { width: Math.round(s.width * SHAPE_SCALE), height: !horizontal && node.shape === 'diamond' ? Math.max(112, Math.round(height * 0.72)) : height, lines: s.lines };
}

export interface NeonInput {
  v: Map<string, VNode>;
  layers: VNode[][];
  chains: Map<string, string[]>;
  reversed: Set<string>;
  sizes: Map<string, { width: number; height: number; lines: string[] }>;
}

/** Edges sharing a trunk: all into one box (`in`) or all out of one box (`out`). */
interface Shared {
  key: string;
  kind: 'in' | 'out';
  edges: FlowEdge[];
}

/**
 * Groups edges that may share a trunk. Edges are taken in declaration order;
 * each joins the earliest group it fits, or pairs with the earliest waiting
 * edge it matches, and never belongs to two groups.
 */
function shareEdges(diagram: FlowDiagram, reversed: Set<string>): Map<string, Shared> {
  const nodes = new Map(diagram.nodes.map((n) => [n.id, n]));
  const style = (e: FlowEdge): string => `${e.stroke} ${e.head} ${e.tail} ${neonColor(nodes.get(e.to))}`;
  const keys = (e: FlowEdge): [string, string] => [`in ${e.to}\u0000${style(e)}`, `out ${e.from}\u0000${style(e)}`];
  const open = new Map<string, Shared>();
  const member = new Map<string, Shared>();
  const waiting: FlowEdge[] = [];
  for (const e of diagram.edges) {
    if (e.from === e.to || reversed.has(e.id) || e.label || e.stroke === 'invisible') continue;
    const mine = keys(e);
    const joined = [...open.values()].find((g) => mine.includes(g.key));
    if (joined) {
      joined.edges.push(e);
      member.set(e.id, joined);
      continue;
    }
    const at = waiting.findIndex((w) => keys(w).some((k) => mine.includes(k)));
    if (at < 0) {
      waiting.push(e);
      continue;
    }
    const [partner] = waiting.splice(at, 1) as [FlowEdge];
    const key = keys(partner).find((k) => mine.includes(k)) as string;
    const group: Shared = { key, kind: key.startsWith('in ') ? 'in' : 'out', edges: [partner, e] };
    open.set(key, group);
    member.set(partner.id, group);
    member.set(e.id, group);
  }
  return member;
}

/** How far the outline lies from the centre along the rank axis, at `off` across it. */
function depth(shape: NodeShape, off: number, across: number, along: number): number {
  const t = across > 0 ? Math.min(1, Math.abs(off) / (across / 2)) : 0;
  if (shape === 'diamond') return (along / 2) * (1 - t);
  if (shape === 'circle' || shape === 'doublecircle') return (along / 2) * Math.sqrt(1 - t * t);
  return along / 2;
}

interface Bundle {
  lo: number;
  hi: number;
  shared?: 'in' | 'out';
  lane: number;
  /**
   * Set when a line bending here has a head on the box at this end of the gap:
   * how much further than the edge of its rank that box's outline lies.
   */
  upperHead?: number;
  lowerHead?: number;
  /** Cross positions of the stubs before and after the bend. */
  from: number[];
  to: number[];
}

/**
 * Gives each bend of one gap a lane. Bends that overlap across the gap get
 * different lanes, and a line leaving at some position turns before a line
 * arriving at that position, so their stubs do not run over each other.
 * Returns the number of lanes.
 */
function assignLanes(bundles: Bundle[]): number {
  const before = (a: Bundle, b: Bundle): boolean => a !== b && a.from.some((x) => b.to.some((y) => Math.abs(x - y) < 12));
  const waiting = [...bundles].sort((a, b) => a.lo - b.lo || a.hi - b.hi);
  const lanes: Bundle[][] = [];
  const placed: Bundle[] = [];
  while (waiting.length > 0) {
    // A circle of constraints cannot be met; take the first waiting bend then.
    const at = Math.max(0, waiting.findIndex((b) => !waiting.some((a) => before(a, b))));
    const [next] = waiting.splice(at, 1) as [Bundle];
    let lane = Math.max(0, ...placed.filter((a) => before(a, next)).map((a) => a.lane + 1));
    while (lanes[lane]?.some((o) => o.hi + 12 >= next.lo && next.hi + 12 >= o.lo)) lane++;
    next.lane = lane;
    (lanes[lane] ??= []).push(next);
    placed.push(next);
  }
  return lanes.length;
}

/**
 * The corners of a shared trunk. A branch that leaves while others run further
 * meets the trunk squarely, and then so does the junction itself; the outermost
 * branches stay rounded.
 */
function squareCorners(bundle: Bundle, branch: number, trunk: number): { branch: boolean; junction: boolean } {
  const others = bundle.shared === 'out' ? bundle.to : bundle.from;
  const passes = (u: number): boolean => others.some((o) => (o - trunk) * (u - trunk) > 0 && Math.abs(o - trunk) > Math.abs(u - trunk) + 1);
  return { branch: passes(branch), junction: others.some(passes) };
}

/** Least space between two arrow tips on one side of a box. */
const TIPS = 56;

/** Space between a group's icon, as high as the title text, and the title. */
export const TITLE_ICON_GAP = 8;

/** The drawn width of a group title. It is set in a heavier weight than the width table. */
const titleTextWidth = (label: string, font: number): number => Math.ceil(lineWidth(label, font) * 1.08);

export function layoutNeon(diagram: FlowDiagram, input: NeonInput): FlowLayout {
  // A title with no clear spot in its frame is given room that no line can enter, and the diagram is laid out again.
  const titleRoom = new Set<string>();
  let result = attempt(diagram, input, titleRoom);
  while (result.crowded.some((id) => !titleRoom.has(id))) {
    for (const id of result.crowded) titleRoom.add(id);
    result = attempt(diagram, input, titleRoom);
  }
  return result.layout;
}

function attempt(diagram: FlowDiagram, input: NeonInput, titleRoom: ReadonlySet<string>): { layout: FlowLayout; crowded: string[] } {
  const { v, chains, reversed, sizes } = input;
  // The ranks are reordered below, and a second attempt must start from the same order.
  const layers = input.layers.map((layer) => [...layer]);
  const horizontal = diagram.direction === 'LR' || diagram.direction === 'RL';
  const space = neonSpace(horizontal);
  const titleHeight = diagram.config.title ? NEON.titleHeight : 0;
  const flip = diagram.direction === 'BT' || diagram.direction === 'RL';
  const vn = (id: string): VNode => v.get(id) as VNode;
  const sizeOf = new Map(diagram.nodes.map((n) => [n.id, n.look?.size ?? 'normal']));

  // Small boxes of one rank share a width, so they read as a list.
  for (const layer of layers) {
    const small = layer.filter((n) => !n.dummy && sizeOf.get(n.id) === 'small' && n.shape !== undefined && isBoxShape(n.shape));
    const width = Math.max(0, ...small.map((n) => (sizes.get(n.id) as { width: number }).width));
    for (const n of small) {
      const size = sizes.get(n.id) as { width: number; height: number; lines: string[] };
      sizes.set(n.id, { ...size, width });
      if (horizontal) n.h = width;
      else n.w = width;
    }
  }

  // ── Positions across ranks ───────────────────────────────
  const looped = new Set(diagram.edges.filter((e) => e.from === e.to).map((e) => e.from));
  const sep = (a: VNode, b: VNode): number => {
    const small = sizeOf.get(a.id) === 'small' && sizeOf.get(b.id) === 'small';
    const base = a.dummy && b.dummy ? NEON.smallGap : a.dummy || b.dummy ? NEON.boxGap / 2 : small ? NEON.smallGap : NEON.boxGap;
    const groupGap = a.group !== b.group && (a.group !== undefined || b.group !== undefined) ? NEON.groupPad * 2 : 0;
    // A self loop bulges towards the next box and needs the room.
    const loop = looped.has(a.id) ? NEON.boxGap : 0;
    return (a.w + b.w) / 2 + Math.max(base, loop) + groupGap;
  };
  const offsetsOf = (layer: VNode[]): number[] => {
    let acc = 0;
    return layer.map((n, i) => (acc += i > 0 ? sep(layer[i - 1] as VNode, n) : 0));
  };
  for (const layer of layers) {
    const offsets = offsetsOf(layer);
    const middle = (offsets[offsets.length - 1] ?? 0) / 2;
    layer.forEach((n, i) => (n.x = (offsets[i] as number) - middle));
  }
  const neighbours = new Map<string, string[]>();
  for (const chain of chains.values()) {
    for (let i = 1; i < chain.length; i++) {
      const a = chain[i - 1] as string;
      const b = chain[i] as string;
      neighbours.set(a, [...(neighbours.get(a) ?? []), b]);
      neighbours.set(b, [...(neighbours.get(b) ?? []), a]);
    }
  }
  // Enough sweeps for a box and the middle of its neighbours to settle on one line.
  for (let iter = 0; iter < 80; iter++) {
    for (const layer of iter % 2 === 0 ? layers : [...layers].reverse()) {
      const desired: number[] = [];
      const weights: number[] = [];
      for (const n of layer) {
        const ns = (neighbours.get(n.id) ?? []).map((id) => vn(id).x);
        desired.push(ns.length > 0 ? ns.reduce((s, x) => s + x, 0) / ns.length : n.x);
        weights.push(n.dummy ? 2 : ns.length > 0 ? 1 : 0.2);
      }
      const offsets = offsetsOf(layer);
      const fitted = isotonic(desired.map((d, i) => d - (offsets[i] as number)), weights);
      layer.forEach((n, i) => (n.x = (fitted[i] as number) + (offsets[i] as number)));
    }
  }

  // ── Frames: each group's place across the flow ───────────
  const frames: Frames = framesOf(diagram, v.values());
  const framed = frames.groups.length > 0;
  const frameRules = { pad: NEON.groupPad, title: NEON.groupLabel, clear: NEON.groupClear, lineClear: NEON.groupLineClear };
  const titleWidths = new Map(frames.groups.map((g) => [g.id, titleTextWidth(g.label, space.text) + (groupLook(g.classes, diagram.classDefs).icon ? space.text + TITLE_ICON_GAP : 0)]));
  // The room for a title: running down, a column beside the group's boxes; running sideways, a wider left side.
  const titleColumn = new Map<string, number>();
  const lead = new Map<string, number>();
  for (const g of frames.groups) {
    if (!titleRoom.has(g.id)) continue;
    const width = titleWidths.get(g.id) as number;
    if (!horizontal) {
      titleColumn.set(g.id, width + NEON.groupLineClear * 2);
      continue;
    }
    const left = (frames.span.get(g.id) as [number, number])[flip ? 1 : 0];
    // Lines bend between columns only, so the title is clear above the boxes of the frame's first column.
    const column = Math.max(0, ...(layers[left] as VNode[]).filter((n) => !n.dummy && frames.path(n.group).includes(g.id)).map((n) => n.h));
    lead.set(g.id, Math.max(0, width + TITLE_SIDE * 2 - column - NEON.groupPad * 2));
  }
  const member = shareEdges(diagram, reversed);
  let across = new Map<string, { low: number; high: number }>();
  if (framed) {
    assignLineGroups(frames, v, chains);
    const inRankOrder = layers.flat().filter((n) => !n.dummy).map((n) => n.id);
    // The places so far are those without frames. A line that is level in them, inside one
    // group or outside all of them, stays level. One that crosses a frame may have to follow it.
    const keep = [...chains].flatMap(([id, c]): Array<[string, string]> => {
      const [from, to] = [vn(c[0] as string), vn(c[c.length - 1] as string)];
      // A branch of a shared line has no end of its own to move, so only a level one counts.
      const level = Math.abs(from.x - to.x) <= (member.has(id) ? 2 : NEON.straighten);
      return c.length === 2 && from.group === to.group && level ? [[from.id, to.id]] : [];
    });
    across = placeGroups({
      layers,
      chains,
      frames,
      rules: frameRules,
      horizontal,
      apart: sep,
      straight: NEON.corner * 2,
      looped,
      loopRoom: NEON.boxGap,
      titleWidth: titleWidths,
      titleColumn,
      keep,
      level: mainFlow(inRankOrder, [...chains.values()].map((c) => ({ from: c[0] as string, to: c[c.length - 1] as string })), (id) => vn(id).group !== undefined),
    });
  }
  if (!framed) {
    // Without frames too, a long line keeps one place along its length where its neighbours leave room.
    const all = layers.flat();
    const index = new Map(all.map((n, i) => [n.id, i]));
    const at = all.map((n) => n.x);
    const order = layers.flatMap((layer) => layer.slice(1).map((n, i) => ({ from: index.get(layer[i]!.id)!, to: index.get(n.id)!, least: sep(layer[i]!, n) })));
    const long = [...chains.values()].map((c) => c.slice(1, -1).map((id) => index.get(id)!));
    // Twice: a line that has moved out of the way may let an earlier one become straight.
    for (let pass = 0; pass < 2; pass++) straightenLongLines(at, order, long, Infinity);
    all.forEach((n, i) => (n.x = at[i]!));
  }
  const room = frameRoom(frames, layers.length, frameRules, horizontal, flip, lead);

  // ── Ports: one place per shared group or single edge on each side of a box ──
  interface User {
    toward: number[];
    ends: string[];
    first: number;
  }
  const sides = new Map<string, Map<string, User>>();
  const portKey = new Map<string, { upper: [string, string]; lower: [string, string] }>();
  diagram.edges.forEach((e, index) => {
    const chain = chains.get(e.id);
    if (!chain) return;
    const group = member.get(e.id);
    const claim = (end: 'upper' | 'lower'): [string, string] => {
      const upper = end === 'upper';
      const node = (upper ? chain[0] : chain[chain.length - 1]) as string;
      const side = `${end} ${node}`;
      const user = group && (group.kind === 'out') === upper ? group.key : `edge ${e.id}`;
      const users = sides.get(side) ?? new Map<string, User>();
      const entry = users.get(user) ?? { toward: [], ends: [], first: index };
      entry.toward.push(vn((upper ? chain[1] : chain[chain.length - 2]) as string).x);
      entry.ends.push(node);
      users.set(user, entry);
      sides.set(side, users);
      return [side, user];
    };
    portKey.set(e.id, { upper: claim('upper'), lower: claim('lower') });
  });
  const ports = new Map<string, number>();
  const mean = (xs: number[]): number => xs.reduce((s, x) => s + x, 0) / xs.length;
  for (const [side, users] of sides) {
    const node = vn(side.slice(side.indexOf(' ') + 1));
    const sorted = [...users.entries()].sort((a, b) => mean(a[1].toward) - mean(b[1].toward) || a[1].first - b[1].first);
    sorted.forEach(([user], i) => {
      const span = Math.max(node.w * 0.6, Math.min(node.w * 0.8, TIPS * (sorted.length - 1)));
      ports.set(`${side}\u0000${user}`, sorted.length === 1 ? node.x : node.x - span / 2 + (span * i) / (sorted.length - 1));
    });
  }
  const portOf = (key: [string, string]): number => ports.get(`${key[0]}\u0000${key[1]}`) as number;

  // A step shorter than two corners looks like a fault. An end of such a step moves
  // along its box, to make the stretch level, or else to make the step a full one.
  const full = NEON.corner * 2;
  const small = (d: number): boolean => d >= 0.5 && d < full - 0.5;
  /** The cross positions along an edge: its start port, any dummies, its end port. */
  const stopsOf = (id: string, chain: string[]): number[] => {
    const k = portKey.get(id)!;
    return [portOf(k.upper), ...chain.slice(1, -1).map((d) => vn(d).x), portOf(k.lower)];
  };
  /** Moves a port to `to` if it stays well on its box, in its order, and makes no new small step. */
  const move = (key: [string, string], node: VNode, to: number, fewer = 1): boolean => {
    const from = portOf(key);
    // A single line into a pointed or round shape keeps to the tip.
    const pointed = node.shape === 'diamond' || node.shape === 'circle' || node.shape === 'doublecircle';
    if ((pointed && sides.get(key[0])!.size === 1) || Math.abs(to - node.x) > node.w * 0.4) return false;
    for (const user of sides.get(key[0])!.keys()) {
      const other = portOf([key[0], user]);
      if (user !== key[1] && (to - other) * Math.sign(from - other) < Math.min(TIPS, Math.abs(from - other))) return false;
    }
    const steps = (): number =>
      [...chains].filter(([id]) => Object.values(portKey.get(id) ?? {}).some((p) => p[0] === key[0] && p[1] === key[1])).reduce((sum, [id, chain]) => sum + stopsOf(id, chain).filter((x, i, xs) => i > 0 && small(Math.abs(x - xs[i - 1]!))).length, 0);
    const before = steps();
    ports.set(`${key[0]}\u0000${key[1]}`, to);
    if (steps() <= before - fewer) return true;
    ports.set(`${key[0]}\u0000${key[1]}`, from);
    return false;
  };
  for (const [id, chain] of chains) {
    const k = portKey.get(id);
    if (!k) continue;
    // Running down, the gap between two ranks is too short for two round corners
    // with a step between them: a short step across one gap is made level instead.
    if (!horizontal && chain.length === 2 && space.rankGap < NEON.corner * 2 + NEON.headLine) {
      const [a, b] = stopsOf(id, chain) as [number, number];
      if (Math.abs(a - b) >= full - 0.5 && Math.abs(a - b) < full * 1.5 && !move(k.lower, vn(chain[1]!), a, 0)) move(k.upper, vn(chain[0]!), b, 0);
    }
    for (let i = 0; i + 1 < chain.length; i++) {
      const xs = stopsOf(id, chain);
      if (!small(Math.abs(xs[i]! - xs[i + 1]!))) continue;
      // Only an end of the line has a port to move: the lower one first.
      const ends = [
        ...(i + 2 === chain.length ? [{ key: k.lower, node: vn(chain[i + 1]!), mine: xs[i + 1]!, other: xs[i]! }] : []),
        ...(i === 0 ? [{ key: k.upper, node: vn(chain[0]!), mine: xs[0]!, other: xs[1]! }] : []),
      ];
      if (!ends.some((e) => move(e.key, e.node, e.other))) ends.some((e) => move(e.key, e.node, e.other + Math.sign(e.mine - e.other) * full));
    }
  }

  // ── Where each line crosses over, gap by gap ─────────────
  /** Cross positions of an edge: its start port, any dummies, its end port. */
  const stops = new Map<string, number[]>();
  for (const [id, chain] of chains) {
    const k = portKey.get(id);
    if (!k) continue;
    stops.set(id, [portOf(k.upper), ...chain.slice(1, -1).map((d) => vn(d).x), portOf(k.lower)]);
  }
  /** A label goes on the end of its line that has fewer lines next to it. */
  const nearUpper = (id: string): boolean => {
    const k = portKey.get(id)!;
    return sides.get(k.lower[0])!.size > sides.get(k.upper[0])!.size;
  };
  const gaps = layers.map(() => new Map<string, Bundle>());
  const bundleOf = new Map<string, Bundle>();
  const labelBoxes = new Map(
    diagram.edges.filter((e) => e.label).map((e) => [e.id, measure(e.label as string, space.text, 220)]),
  );
  const labelRoom = layers.map(() => 0);
  const rankSize = layers.map((layer) => Math.max(0, ...layer.map((n) => n.h)));
  for (const e of diagram.edges) {
    const chain = chains.get(e.id);
    const xs = stops.get(e.id);
    if (!chain || !xs) continue;
    const group = member.get(e.id);
    const top = vn(chain[0] as string).rank;
    for (let i = 0; i + 1 < xs.length; i++) {
      const a = xs[i] as number;
      const b = xs[i + 1] as number;
      if (Math.abs(a - b) < 2) continue;
      const inTrunk = group && (group.kind === 'out' ? i === 0 : i === xs.length - 2);
      const key = inTrunk ? group.key : `edge ${e.id} ${i}`;
      const gap = gaps[top + i] as Map<string, Bundle>;
      const bundle = gap.get(key) ?? { lo: Math.min(a, b), hi: Math.max(a, b), lane: 0, from: [], to: [], ...(inTrunk ? { shared: group.kind } : {}) };
      bundle.from.push(a);
      bundle.to.push(b);
      // A line drawn against the flow was routed from its last box to its first.
      const [first, last] = reversed.has(e.id) ? [e.head, e.tail] : [e.tail, e.head];
      const inset = (id: string, cross: number): number => {
        const n = vn(id);
        return (rankSize[n.rank] as number) / 2 - depth(n.shape as NodeShape, cross - n.x, n.w, n.h);
      };
      if (i === 0 && first !== 'none') bundle.upperHead = Math.min(bundle.upperHead ?? Infinity, inset(chain[0] as string, xs[0] as number));
      if (i + 2 === xs.length && last !== 'none') bundle.lowerHead = Math.min(bundle.lowerHead ?? Infinity, inset(chain[chain.length - 1] as string, xs[i + 1] as number));
      bundle.lo = Math.min(bundle.lo, a, b);
      bundle.hi = Math.max(bundle.hi, a, b);
      gap.set(key, bundle);
      bundleOf.set(`${e.id} ${i}`, bundle);
    }
    const box = labelBoxes.get(e.id);
    if (box) {
      const along = horizontal ? box.width + 24 : box.height + 12;
      const bent = xs.some((x, i) => i > 0 && Math.abs(x - (xs[i - 1] as number)) >= 2);
      const at = nearUpper(e.id) ? top : top + xs.length - 2;
      labelRoom[at] = Math.max(labelRoom[at] as number, bent ? along * 2 + space.bentLabel : along + space.plainLabel);
    }
  }
  const lanes = gaps.map((gap) => assignLanes([...gap.values()]));
  /** How far a bend must stay from the two edges of its gap: with `radius` of corner beside a head. */
  const clearOf = (b: Bundle, radius: number): [number, number] => {
    const side = (head: number | undefined): number => (head === undefined ? NEON.tightest : NEON.headLine + radius - head);
    return [side(b.upperHead), side(b.lowerHead)];
  };
  /** The room for bends in gap `r` of this size: it starts after the frames that end there and stops before those that start. */
  const bendRoom = (r: number, b: Bundle, size: number, radius: number): [number, number] => {
    const [upper, lower] = clearOf(b, radius);
    const from = room.ends[r] as number;
    return [Math.max(0, upper - from), size - from - (room.starts[r] as number) - Math.max(0, lower - (room.starts[r] as number))];
  };
  /**
   * Where each bend of a gap goes, measured from where the room for bends starts.
   * Each stays clear of every head: with a full corner where the gap allows, a
   * tight one where it must. `needs` is set when two bends cannot be kept apart.
   */
  const bendsIn = (r: number, size: number): { at: Map<Bundle, number>; needs?: number } => {
    const bundles = [...(gaps[r] as Map<string, Bundle>).values()];
    const count = lanes[r] as number;
    const length = size - (room.ends[r] as number) - (room.starts[r] as number);
    const onlyOut = bundles.every((x) => x.shared === 'out');
    const single = (labelRoom[r] as number) > 0 ? 0.5 : onlyOut ? NEON.fanOutBend : NEON.fanInBend;
    const wish = (b: Bundle): number => (count <= 1 ? single : 0.28 + (0.36 * b.lane) / (count - 1)) * length;
    const at = new Map(
      bundles.map((b) => {
        let [least, most] = bendRoom(r, b, size, NEON.corner);
        if (least > most) {
          const [low, high] = bendRoom(r, b, size, NEON.tightest);
          least = most = Math.max(low, Math.min(high, (least + most) / 2));
        }
        return [b, Math.max(least, Math.min(most, wish(b)))];
      }),
    );
    // Bends that cross the same ground must not be drawn on each other.
    const clash = bundles.some((a) => bundles.some((b) => a.lane < b.lane && Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo) > 6 && Math.abs((at.get(a) as number) - (at.get(b) as number)) < 8));
    if (!clash) return { at };
    // Spread them, in their order, over the room they all allow.
    const rooms = bundles.map((b) => bendRoom(r, b, size, NEON.tightest));
    const low = Math.max(...rooms.map((x) => x[0]));
    const high = Math.min(...rooms.map((x) => x[1]));
    const apart = (count - 1) * 14;
    if (high - low < apart) return { at, needs: size + apart - (high - low) };
    for (const b of bundles) at.set(b, low + ((high - low) * b.lane) / (count - 1));
    return { at };
  };
  const gapSize = gaps.map((gap, r) => {
    const shared = new Set([...gap.values()].map((b) => b.shared));
    const bend = shared.has('in') ? space.fanInGap : shared.has('out') ? space.fanOutGap : space.rankGap;
    const laneRoom = ((lanes[r] as number) - 1) * 28 + space.rankGap;
    const size = Math.max(bend, laneRoom, labelRoom[r] as number);
    // Frames that end or start here need their room, and the bends need theirs between them.
    const frameEdges = (room.ends[r] as number) + (room.starts[r] as number);
    // Every bend here must have a place clear of the heads, outside the room of the frames.
    const bends = [...gap.values()].map((b) => {
      const [upper, lower] = clearOf(b, NEON.tightest);
      return Math.max(upper, room.ends[r] as number) + Math.max(lower, room.starts[r] as number);
    });
    const enough = Math.max(frameEdges > 0 ? Math.max(size, frameEdges + laneRoom) : size, ...bends);
    return bendsIn(r, enough).needs ?? enough;
  });
  const bends = gapSize.map((size, r) => bendsIn(r, size).at);

  // ── Positions along ranks ────────────────────────────────
  const rankStart: number[] = [];
  let total = 0;
  layers.forEach((_, r) => {
    rankStart.push(total);
    total += (rankSize[r] as number) + (r + 1 < layers.length ? (gapSize[r] as number) : 0);
  });
  const middle = (r: number): number => (rankStart[r] as number) + (rankSize[r] as number) / 2;
  // Bends keep out of the room of frames that end or start in their gap, and so out of every title strip.
  const bendAt = (r: number, b: Bundle): number => (rankStart[r] as number) + (rankSize[r] as number) + (room.ends[r] as number) + (bends[r]!.get(b) as number);

  const toXY = (cross: number, rank: number): Point => {
    const rr = flip ? total - rank : rank;
    return horizontal ? { x: rr, y: cross } : { x: cross, y: rr };
  };

  const laid = new Map<string, LaidOutNode>();
  for (const n of diagram.nodes) {
    const node = vn(n.id);
    const s = sizes.get(n.id) as { width: number; height: number; lines: string[] };
    const p = toXY(node.x, middle(node.rank));
    laid.set(n.id, { id: n.id, x: p.x, y: p.y, width: s.width, height: s.height, shape: n.shape, lines: s.lines, node: n });
  }

  // ── Routes ───────────────────────────────────────────────
  const edges: LaidOutEdge[] = [];
  for (const e of diagram.edges) {
    const a = laid.get(e.from);
    const b = laid.get(e.to);
    if (!a || !b) continue;
    let route: Route;
    let labelAt: Point | undefined;
    if (e.from === e.to) {
      const k = 70;
      const h = 26;
      if (horizontal) {
        const y = a.y + a.height / 2;
        route = { segments: [{ p0: { x: a.x - h, y }, c1: { x: a.x - k, y: y + k }, c2: { x: a.x + k, y: y + k }, p1: { x: a.x + h, y } }] };
      } else {
        const x = a.x + a.width / 2;
        route = { segments: [{ p0: { x, y: a.y - h }, c1: { x: x + k, y: a.y - k }, c2: { x: x + k, y: a.y + k }, p1: { x, y: a.y + h } }] };
      }
    } else {
      const chain = chains.get(e.id) as string[];
      const xs = stops.get(e.id) as number[];
      const upper = vn(chain[0] as string);
      const lower = vn(chain[chain.length - 1] as string);
      const upperShape = laid.get(upper.id)!.shape;
      const lowerShape = laid.get(lower.id)!.shape;
      const startV = middle(upper.rank) + depth(upperShape, (xs[0] as number) - upper.x, upper.w, upper.h);
      const endV = middle(lower.rank) - depth(lowerShape, (xs[xs.length - 1] as number) - lower.x, lower.w, lower.h);
      let cross = xs[0] as number;
      const pts: Array<[number, number]> = [[cross, startV]];
      let lastBend: number | undefined;
      let firstBend: number | undefined;
      const sharp: Array<[number, number]> = [];
      for (let i = 0; i + 1 < xs.length; i++) {
        const bundle = bundleOf.get(`${e.id} ${i}`);
        const next = xs[i + 1] as number;
        if (!bundle || Math.abs(next - cross) < 2) continue;
        const at = bendAt(upper.rank + i, bundle);
        if (bundle.shared) {
          const out = bundle.shared === 'out';
          const square = squareCorners(bundle, out ? next : cross, out ? cross : next);
          if (out ? square.junction : square.branch) sharp.push([cross, at]);
          if (out ? square.branch : square.junction) sharp.push([next, at]);
        }
        pts.push([cross, at], [next, at]);
        cross = next;
        firstBend ??= at;
        lastBend = at;
      }
      pts.push([cross, endV]);
      const xy = pts.map(([c, r]) => toXY(c, r));
      if (reversed.has(e.id)) xy.reverse();
      const reserve = (head: FlowEdge['head']): number => (head === 'none' ? 0 : NEON.headLine);
      const corners = sharp.map(([c, r]) => toXY(c, r));
      const isSquare = (p: Point): boolean => corners.some((q) => Math.abs(p.x - q.x) < 0.01 && Math.abs(p.y - q.y) < 0.01);
      route = roundedRoute(xy, NEON.corner, reserve(e.tail), reserve(e.head), isSquare);
      if (labelBoxes.has(e.id)) {
        const gapMiddle = (r: number): number => (rankStart[r] as number) + (rankSize[r] as number) + (gapSize[r] as number) / 2;
        labelAt = nearUpper(e.id)
          ? toXY(xs[0] as number, firstBend === undefined ? gapMiddle(upper.rank) : (startV + firstBend) / 2)
          : toXY(cross, lastBend === undefined ? gapMiddle(lower.rank - 1) : (lastBend + endV) / 2);
      }
    }
    const box = labelBoxes.get(e.id);
    const at = labelAt ?? pointAt(route, 0.5);
    const shared = member.get(e.id);
    edges.push({
      id: e.id,
      from: e.from,
      to: e.to,
      route,
      path: routeToPath(route),
      edge: e,
      ...(shared ? { shared: shared.key.replace(/\u0000/g, ' ') } : {}),
      ...(box ? { label: { lines: box.lines, x: at.x, y: at.y, width: box.width + 22, height: box.height + 10 } } : {}),
    });
  }

  // A label that would lie on a box, an arrow head or an earlier label slides along its line to the nearest clear place.
  const taken: Array<{ x: number; y: number; width: number; height: number }> = [...laid.values()];
  const headRoom = NEON.arrowLength + 16;
  for (const e of edges) {
    const end = e.edge.head === 'none' ? undefined : trimEnd(e.route, NEON.arrowGap + NEON.arrowLength / 2).segments.slice(-1)[0]?.p1;
    if (end) taken.push({ x: end.x, y: end.y, width: headRoom, height: headRoom });
  }
  for (const { label, route } of edges) {
    if (!label) continue;
    const clear = (p: Point): boolean => taken.every((r) => Math.abs(p.x - r.x) >= (label.width + r.width) / 2 || Math.abs(p.y - r.y) >= (label.height + r.height) / 2);
    for (let k = 0; !clear(label) && k < 40; k++) {
      const p = pointAt(route, 0.5 + (k % 2 ? 1 : -1) * Math.ceil((k + 1) / 2) * 0.024);
      if (clear(p)) Object.assign(label, p);
    }
    taken.push(label);
  }

  const groups = frameRects(frames, laid, across, frameRules, horizontal, lead);
  const crowded: string[] = [];
  for (const g of groups) {
    const spot = titleSpot(g.rect, titleWidths.get(g.id) as number, edges, space.text);
    if (spot === undefined) crowded.push(g.id);
    else g.titleX = spot;
  }

  // ── Normalise into the viewport ─────────────────────────
  const around = (x: number, y: number, width: number, height: number): Rect => ({ x: x - width / 2, y: y - height / 2, width, height });
  const boxes: Rect[] = [
    ...[...laid.values()].map((n) => around(n.x, n.y, n.width, n.height)),
    ...groups.map((g) => g.rect),
    ...edges.flatMap((e) => (e.label ? [around(e.label.x, e.label.y, e.label.width, e.label.height)] : [])),
    ...edges.flatMap((e) => e.route.segments.flatMap((s) => [s.p0, s.p1, pointOn(s, 0.5)]).map((p) => around(p.x, p.y, 0, 0))),
  ];
  const minX = boxes.length ? Math.min(...boxes.map((b) => b.x)) : 0;
  const minY = boxes.length ? Math.min(...boxes.map((b) => b.y)) : 0;
  const maxX = boxes.length ? Math.max(...boxes.map((b) => b.x + b.width)) : 0;
  const maxY = boxes.length ? Math.max(...boxes.map((b) => b.y + b.height)) : 0;
  const dx = space.margin - minX;
  const dy = space.margin + titleHeight - minY;
  const shift = (p: Point): Point => ({ x: p.x + dx, y: p.y + dy });
  for (const n of laid.values()) {
    n.x += dx;
    n.y += dy;
  }
  for (const e of edges) {
    e.route = { segments: e.route.segments.map((s) => ({ p0: shift(s.p0), c1: shift(s.c1), c2: shift(s.c2), p1: shift(s.p1) })) };
    e.path = routeToPath(e.route);
    if (e.label) {
      e.label.x += dx;
      e.label.y += dy;
    }
  }
  for (const g of groups) {
    g.rect = { ...g.rect, x: g.rect.x + dx, y: g.rect.y + dy };
    if (g.titleX !== undefined) g.titleX += dx;
  }

  const titleWidth = diagram.config.title ? measure(diagram.config.title, 34, 4000).width + space.margin * 2 : 0;
  const layout: FlowLayout = {
    kind: 'flow',
    look: 'neon',
    width: Math.ceil(Math.max(maxX - minX + space.margin * 2, titleWidth, 320)),
    height: Math.ceil(maxY - minY + space.margin * 2 + titleHeight),
    nodes: [...laid.values()],
    edges,
    groups,
    titleHeight,
    horizontal,
  };
  return { layout, crowded };
}

function pointOn(s: Route['segments'][number], t: number): Point {
  return pointAt({ segments: [s] }, t);
}
