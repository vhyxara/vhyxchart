/** Flowcharts and state diagrams, plain. */
import type { FlowDiagram } from '../model.js';
import type { FlowLayout } from '../layout/types.js';
import { pointAt } from '../layout/geometry.js';
import { measure } from '../layout/text.js';
import type { Frame } from '../timeline/index.js';
import { classicLookNode } from './look.js';
import type { RenderHooks } from './options.js';
import { shapeMarkup, styleDecl } from './shapes.js';
import { esc, n2, textBlock } from './text.js';

/**
 * The selector that picks out one drawing. The element name makes its rules a
 * little stronger than the shared stylesheet of any other drawing on the page,
 * and still weaker than the states of its own. A neon drawing's rules are all
 * one class stronger; see `baseCss`.
 */
export const scope = (id: string, neon: boolean): string => `svg${neon ? '.vc-neon' : ''}[data-vc-id="${id}"]`;

/** The file's own colours. `scope` picks out this drawing. */
export function flowScopedCss(d: FlowDiagram, scope: string): string {
  let css = '';
  for (const [name, style] of Object.entries(d.classDefs)) {
    const decl = styleDecl(style);
    const textColor = style['color'];
    if (decl) css += `${scope} .vc-c-${name}>.vc-shape{${decl}}`;
    if (textColor && /^[#\w]+$/.test(textColor)) css += `${scope} .vc-c-${name}>text{fill:${textColor}}`;
  }
  for (const node of d.nodes) {
    const decl = styleDecl(node.style);
    if (decl) css += `${scope} [data-vc-node="${esc(node.id)}"]>.vc-shape{${decl}}`;
  }
  return css;
}

export function renderFlowStructure(d: FlowDiagram, l: FlowLayout, id: string, frame?: Frame, hooks?: RenderHooks): string {
  let out = '';
  out += '<g class="vc-groups">';
  for (const g of l.groups) {
    const cls = g.classes.map((c) => ` vc-c-${esc(c)}`).join('');
    out += `<g class="vc-group${cls}" data-vc-group="${esc(g.id)}"><rect x="${n2(g.rect.x)}" y="${n2(g.rect.y)}" width="${n2(g.rect.width)}" height="${n2(g.rect.height)}" rx="10"/><text x="${n2(g.rect.x + 12)}" y="${n2(g.rect.y + 13)}">${esc(g.label)}</text></g>`;
  }
  out += '</g><g class="vc-edges">';
  for (const e of l.edges) {
    const head = e.edge.head === 'arrow' ? ` marker-end="url(#${id}-arrow)"` : e.edge.head === 'circle' ? ` marker-end="url(#${id}-circle)"` : e.edge.head === 'cross' ? ` marker-end="url(#${id}-cross)"` : '';
    const tail = e.edge.tail === 'arrow' ? ` marker-start="url(#${id}-arrow)"` : e.edge.tail === 'circle' ? ` marker-start="url(#${id}-circle)"` : e.edge.tail === 'cross' ? ` marker-start="url(#${id}-cross)"` : '';
    const active = frame?.activeEdges[e.id] ? ' data-active=""' : '';
    const visited = frame?.visitedEdges[e.id] ? ' data-visited=""' : '';
    out += `<g class="vc-edge" data-vc-edge="${esc(e.id)}" data-stroke="${e.edge.stroke}"${active}${visited}>`;
    out += `<path class="vc-edge-glow" d="${e.path}"/><path class="vc-edge-path" d="${e.path}"${head}${tail}/>`;
    out += hooks?.edge?.(e.id) ?? '';
    if (e.label) {
      const lb = e.label;
      out += `<g class="vc-edge-label"><rect x="${n2(lb.x - lb.width / 2)}" y="${n2(lb.y - lb.height / 2)}" width="${n2(lb.width)}" height="${n2(lb.height)}" rx="4"/>${textBlock(lb.lines, lb.x, lb.y, 15)}</g>`;
    }
    out += '</g>';
  }
  out += '</g><g class="vc-nodes">';
  for (const n of l.nodes) {
    const classes = n.node.classes.map((c) => ` vc-c-${esc(c)}`).join('');
    const state = frame?.nodeStates[n.id];
    const pulse = frame?.pulses[n.id] ?? 0;
    const scale = pulse > 0 ? ` scale(${n2(1 + pulse * 0.06)})` : '';
    out += `<g class="vc-node${classes}" data-vc-node="${esc(n.id)}"${state && state !== 'idle' ? ` data-state="${state}"` : ''} transform="translate(${n2(n.x)},${n2(n.y)})${scale}">`;
    if (n.node.look) {
      out += classicLookNode(n, hooks?.node?.(n.id) ?? '');
    } else {
      out += shapeMarkup(n);
      out += hooks?.node?.(n.id) ?? '';
      out += textBlock(n.lines, 0, 0, 19);
    }
    out += '</g>';
  }
  out += '</g>';
  return out;
}

/** Where a note box goes: beside its node, or centred at the bottom. */
export function notePosition(l: FlowLayout, target: string | undefined, w: number, h: number, band: number): { x: number; y: number } {
  const node = target ? l.nodes.find((n) => n.id === target) : undefined;
  if (!node) return { x: (l.width - w) / 2, y: l.height + band - h - 8 };
  let x = node.x + node.width / 2 - 6;
  let y = node.y - node.height / 2 - h - 6;
  if (x + w > l.width - 4) x = node.x - node.width / 2 - w + 6;
  if (y < 4) y = node.y + node.height / 2 + 6;
  return { x: Math.max(4, x), y };
}

export function renderFlowDynamic(l: FlowLayout, frame: Frame, band: number): string {
  let out = '';
  for (const tk of frame.tokens) {
    const edge = l.edges.find((e) => e.id === tk.edgeId);
    if (!edge) continue;
    const p = pointAt(edge.route, tk.reverse ? 1 - tk.progress : tk.progress);
    out += `<g class="vc-token" transform="translate(${n2(p.x)},${n2(p.y)})"><circle class="vc-token-halo" r="11"/><circle class="vc-token-dot" r="6"/>`;
    if (tk.label) {
      const w = measure(tk.label, 11, 400).width + 14;
      out += `<g class="vc-token-label"><rect x="${n2(-w / 2)}" y="-31" width="${n2(w)}" height="18" rx="9"/><text x="0" y="-22">${esc(tk.label)}</text></g>`;
    }
    out += '</g>';
  }
  for (const note of frame.notes) {
    const box = measure(note.text, 12, 220);
    const w = box.width + 20;
    const h = box.height + 12;
    const pos = notePosition(l, note.target, w, h, band);
    out += `<g class="vc-note" opacity="${n2(note.opacity)}"><rect x="${n2(pos.x)}" y="${n2(pos.y)}" width="${n2(w)}" height="${n2(h)}" rx="6"/>${textBlock(box.lines, pos.x + w / 2, pos.y + h / 2, 16)}</g>`;
  }
  return out;
}

// ── Sequence ─────────────────────────────────────────────
