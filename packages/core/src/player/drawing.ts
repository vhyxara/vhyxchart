/** Shows one moment of a story on a drawing already on the page, changing only what differs. */
import type { Diagram } from '../model.js';
import type { Layout } from '../layout/types.js';
import type { Frame } from '../timeline/index.js';
import { renderDynamic } from '../render/svg.js';
import type { GlowChannel } from '../looks/neon/render.js';
import { slot } from '../looks/slot.js';

const setAttr = (el: Element, name: string, value: string | null): void => {
  if (value === null) {
    if (el.hasAttribute(name)) el.removeAttribute(name);
  } else if (el.getAttribute(name) !== value) {
    el.setAttribute(name, value);
  }
};

export interface Drawing {
  show(diagram: Diagram, lay: Layout, frame: Frame): void;
}

/** Finds the parts of a drawing that a story changes. */
export function readDrawing(svg: SVGSVGElement): Drawing {
  const nodeEls = new Map<string, Element>();
  const edgeEls = new Map<string, Element>();
  const litEls = new Map<string, Element>();
  /** `look: neon`: the glow elements inside each node. */
  const glowEls = new Map<string, Element[]>();
  const msgEls = new Map<number, Element>();
  const revealEls = new Map<string, Element>();
  const cellEls = new Map<number, Element>();
  const dynamic = svg.querySelector('.vc-dynamic');
  svg.querySelectorAll('[data-vc-node]').forEach((n) => nodeEls.set(n.getAttribute('data-vc-node') ?? '', n));
  svg.querySelectorAll('[data-vc-edge]').forEach((n) => edgeEls.set(n.getAttribute('data-vc-edge') ?? '', n));
  svg.querySelectorAll('[data-vc-lit]').forEach((n) => litEls.set(n.getAttribute('data-vc-lit') ?? '', n));
  for (const [id, node] of nodeEls) glowEls.set(id, Array.from(node.querySelectorAll('[data-vc-glow]')));
  svg.querySelectorAll('[data-vc-msg]').forEach((n) => msgEls.set(Number(n.getAttribute('data-vc-msg')), n));
  svg.querySelectorAll('[data-vc-reveal]').forEach((n) => revealEls.set(n.getAttribute('data-vc-reveal') ?? '', n));
  svg.querySelectorAll('[data-vc-cell]').forEach((n) => cellEls.set(Number(n.getAttribute('data-vc-cell')), n));

  return {
    show(diagram, lay, frame) {
      if (lay.kind === 'flow') {
        for (const n of lay.nodes) {
          const el = nodeEls.get(n.id);
          if (!el) continue;
          const st = frame.nodeStates[n.id];
          setAttr(el, 'data-state', st && st !== 'idle' ? st : null);
          if (lay.look === 'neon') {
            // Neon boxes never change size: activity is their glow.
            const level = slot.neon!.neonNodeLevel(frame, n.id);
            setAttr(el, 'opacity', level.opacity < 1 ? String(level.opacity) : null);
            for (const g of glowEls.get(n.id) ?? []) setAttr(g, 'opacity', level.glow[g.getAttribute('data-vc-glow') as GlowChannel].toFixed(3));
          } else {
            const p = frame.pulses[n.id] ?? 0;
            setAttr(el, 'transform', `translate(${n.x},${n.y})${p > 0 ? ` scale(${(1 + p * 0.06).toFixed(3)})` : ''}`);
          }
        }
        for (const [id, el] of edgeEls) {
          setAttr(el, 'data-active', frame.activeEdges[id] ? '' : null);
          setAttr(el, 'data-visited', frame.visitedEdges[id] ? '' : null);
        }
        for (const [id, el] of litEls) setAttr(el, 'opacity', slot.neon!.neonEdgeLevel(frame, id).toFixed(3));
      } else if (lay.kind === 'sequence') {
        for (const [i, el] of msgEls) {
          const p = frame.messages[i];
          setAttr(el, 'data-state', p === undefined ? 'pending' : p < 1 ? 'sending' : 'sent');
          const past = frame.earlier?.[i];
          setAttr(el, 'data-past', past ? '' : null);
          const path = el.querySelector('.vc-msg-path');
          if (path) {
            // A line's head is a drawing of its own: earlier lines take the grey one.
            setAttr(path, 'marker-end', path.getAttribute('marker-end')!.replace(/(-g)?\)$/, past ? '-g)' : ')'));
            // Only a solid line is drawn in; a dotted one has its dashes and their offset from the drawing.
            if (el.getAttribute('data-stroke') !== 'solid') continue;
            const drawing = p !== undefined && p < 1;
            setAttr(path, 'stroke-dasharray', drawing ? '1' : null);
            setAttr(path, 'stroke-dashoffset', drawing ? String(1 - p) : null);
          }
        }
        for (const [id, el] of revealEls) setAttr(el, 'data-hidden', frame.revealed[id] ? null : '');
      } else {
        for (const [i, el] of cellEls) {
          const mark = frame.array?.marks[i];
          setAttr(el, 'data-state', mark ?? null);
          setAttr(el, 'data-compare', frame.array?.compare?.includes(i) ? '' : null);
        }
      }
      if (dynamic) dynamic.innerHTML = renderDynamic(diagram, lay, frame);
    },
  };
}
