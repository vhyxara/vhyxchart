/** The frames of a `look: neon` diagram with groups, and where each title goes. */
import { sampleRoute, type Point, type Rect } from '../../layout/geometry.js';
import { innermost, type FrameRules, type Frames } from './groups.js';
import type { LaidOutEdge, LaidOutGroup, LaidOutNode } from '../../layout/types.js';

/** The title is centred this far below the top of its frame, and starts at least this far from its sides. */
export const TITLE_DROP = 24;
export const TITLE_SIDE = 20;

/**
 * Frame rectangles, outermost first. Across the flow they take the places chosen
 * for them; along the flow they wrap their boxes and inner frames, with `lead`
 * added on the left in a sideways flow.
 */
export function frameRects(
  frames: Frames,
  nodes: ReadonlyMap<string, LaidOutNode>,
  across: ReadonlyMap<string, { low: number; high: number }>,
  rules: FrameRules,
  horizontal: boolean,
  lead: ReadonlyMap<string, number>,
): LaidOutGroup[] {
  const rects = new Map<string, Rect>();
  const innerFirst = [...frames.groups].sort((a, b) => frames.path(b.id).length - frames.path(a.id).length);
  for (const g of innerFirst) {
    const parts: Rect[] = [...nodes.values()]
      .filter((n) => innermost(frames, n.node.group) === g.id)
      .map((n) => ({ x: n.x - n.width / 2, y: n.y - n.height / 2, width: n.width, height: n.height }));
    for (const inner of frames.groups) {
      const rect = frames.parentOf(inner.id) === g.id ? rects.get(inner.id) : undefined;
      if (rect) parts.push(rect);
    }
    const { low, high } = across.get(g.id)!;
    if (horizontal) {
      const x = Math.min(...parts.map((p) => p.x)) - rules.pad - (lead.get(g.id) ?? 0);
      const right = Math.max(...parts.map((p) => p.x + p.width)) + rules.pad;
      rects.set(g.id, { x, y: low, width: right - x, height: high - low });
    } else {
      const y = Math.min(...parts.map((p) => p.y)) - rules.pad - rules.title;
      const bottom = Math.max(...parts.map((p) => p.y + p.height)) + rules.pad;
      rects.set(g.id, { x: low, y, width: high - low, height: bottom - y });
    }
  }
  return frames.groups
    .map((g) => ({ id: g.id, label: g.label, rect: rects.get(g.id)!, depth: frames.path(g.id).length - 1, classes: g.classes }))
    .sort((a, b) => a.depth - b.depth);
}

/**
 * Where a title `width` wide can start along the top of `frame` without a line
 * or a line label over it: the leftmost such place, or undefined.
 */
export function titleSpot(frame: Rect, width: number, edges: readonly LaidOutEdge[], fontSize: number): number | undefined {
  const middle = frame.y + TITLE_DROP;
  const top = middle - fontSize * 0.6;
  const bottom = middle + fontSize * 0.6;
  // Lines are kept this far from the letters.
  const margin = 8;
  const taken: Array<[number, number]> = [];
  for (const e of edges) {
    if (e.edge.stroke === 'invisible') continue;
    if (e.label) {
      const { x, y, width: w, height: h } = e.label;
      if (y + h / 2 > top && y - h / 2 < bottom) taken.push([x - w / 2, x + w / 2]);
    }
    for (const segment of e.route.segments) {
      const ys = [segment.p0.y, segment.c1.y, segment.c2.y, segment.p1.y];
      if (Math.max(...ys) < top - margin || Math.min(...ys) > bottom + margin) continue;
      const { points } = sampleRoute({ segments: [segment] });
      for (let i = 1; i < points.length; i++) {
        const [a, b] = [points[i - 1] as Point, points[i] as Point];
        if (Math.max(a.y, b.y) < top - margin || Math.min(a.y, b.y) > bottom + margin) continue;
        taken.push([Math.min(a.x, b.x), Math.max(a.x, b.x)]);
      }
    }
  }
  taken.sort((a, b) => a[0] - b[0]);
  let start = frame.x + TITLE_SIDE;
  for (const [from, to] of taken) {
    if (to + margin <= start) continue;
    if (from - margin >= start + width) break;
    start = to + margin;
  }
  // A hair of room, so that rounding cannot turn a fit into a miss.
  return start + width <= frame.x + frame.width - TITLE_SIDE + 0.5 ? start : undefined;
}
