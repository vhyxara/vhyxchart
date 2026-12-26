import type { FlowDiagram } from '../model.js';
import type { Rect } from './geometry.js';
import { measure } from './text.js';
import type { LaidOutGroup, LaidOutNode } from './types.js';

/** Group boxes around their members, outermost first. */
export function layoutGroups(diagram: FlowDiagram, nodes: Iterable<LaidOutNode>, pad: number, labelHeight: number, fontSize: number): LaidOutGroup[] {
  const laid = [...nodes];
  const depthOf = (id: string): number => {
    let d = 0;
    let g = diagram.groups.find((x) => x.id === id);
    while (g?.parent !== undefined) {
      d++;
      g = diagram.groups.find((x) => x.id === g?.parent);
    }
    return d;
  };
  const rects = new Map<string, Rect>();
  const byDepth = [...diagram.groups].sort((a, b) => depthOf(b.id) - depthOf(a.id));
  for (const g of byDepth) {
    const members: Rect[] = [];
    for (const n of laid) {
      if (n.node.group === g.id) members.push({ x: n.x - n.width / 2, y: n.y - n.height / 2, width: n.width, height: n.height });
    }
    for (const child of diagram.groups.filter((c) => c.parent === g.id)) {
      const r = rects.get(child.id);
      if (r) members.push(r);
    }
    if (members.length === 0) continue;
    const minX = Math.min(...members.map((m) => m.x)) - pad;
    const minY = Math.min(...members.map((m) => m.y)) - pad - labelHeight;
    const maxX = Math.max(...members.map((m) => m.x + m.width)) + pad;
    const maxY = Math.max(...members.map((m) => m.y + m.height)) + pad;
    const labelW = measure(g.label, fontSize, 400 * (fontSize / 12)).width + pad * 2;
    rects.set(g.id, { x: minX, y: minY, width: Math.max(maxX - minX, labelW), height: maxY - minY });
  }
  return diagram.groups
    .filter((g) => rects.has(g.id))
    .map((g) => ({ id: g.id, label: g.label, rect: rects.get(g.id) as Rect, depth: depthOf(g.id), classes: g.classes }))
    .sort((a, b) => a.depth - b.depth);
}
