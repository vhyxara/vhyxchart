/** Icons, badges, sizes and accents on the standard drawing (without `look: neon`). */
import type { FlowDiagram } from '../model.js';
import type { LaidOutNode } from '../layout/types.js';
import { CLASSIC_SIZES, isBoxShape, lookBox } from '../layout/look-box.js';
import { iconMarkup } from '../look.js';
import { esc, shapeMarkup, textBlock } from './svg.js';

/** Theme colours of the named accents; orange has no theme variable. */
const ACCENTS: ReadonlyMap<string, readonly [string, string]> = new Map([
  ['blue', ['var(--vc-blue)', 'var(--vc-blue-soft)']],
  ['green', ['var(--vc-green)', 'var(--vc-green-soft)']],
  ['red', ['var(--vc-red)', 'var(--vc-red-soft)']],
  ['purple', ['var(--vc-purple)', 'var(--vc-purple-soft)']],
  ['gray', ['var(--vc-gray)', 'var(--vc-gray-soft)']],
  ['orange', ['#f97316', 'rgba(249,115,22,.16)']],
]);

function colours(accent: string): readonly [string, string] {
  return ACCENTS.get(accent) ?? [accent, `${accent}29`];
}

export function classicLookCss(d: FlowDiagram, id: string): string {
  let css = '';
  for (const node of d.nodes) {
    if (!node.look?.accent) continue;
    const [stroke, fill] = colours(node.look.accent);
    css += `[data-vc-id="${id}"] [data-vc-node="${esc(node.id)}"]>.vc-shape{stroke:${stroke};fill:${fill}}`;
  }
  return css;
}

/** Children of a node group that has look settings. `overlay` goes between shape and content. */
export function classicLookNode(n: LaidOutNode, overlay: string, classic = false): string {
  const look = n.node.look ?? {};
  const size = look.size ?? 'normal';
  const accent = look.accent ? colours(look.accent)[0] : 'var(--vc-node-text)';
  let out = shapeMarkup(n) + overlay;
  if (!(look.icon || look.badge || size !== 'normal')) return out + textBlock(n.lines, 0, 0, 19);
  const spec = CLASSIC_SIZES[size];
  const box = isBoxShape(n.shape) ? lookBox(n.node, false) : undefined;
  if (box?.icon && look.icon) out += iconMarkup(look.icon, box.icon.x, box.icon.y, box.icon.size, accent);
  const text = box?.text ?? { x: 0, y: 0, anchor: 'middle' };
  out += textBlock(n.lines, text.x, text.y, spec.line).replace('<text', `<text style="font-size:${spec.font}px;text-anchor:${text.anchor}"`);
  if (box?.badge && look.badge) {
    const { x, y, size: s } = box.badge;
    const fill = look.accent ? accent : classic ? 'var(--vc-blue)' : 'var(--vc-badge)';
    out += `<rect class="vc-badge" x="${x - s / 2}" y="${y - s / 2}" width="${s}" height="${s}" rx="${s / 4}" style="fill:${fill}"/>`;
    out += iconMarkup(look.badge, x - s * 0.36, y - s * 0.36, s * 0.72, look.accent || classic ? '#ffffff' : 'var(--vc-badge-text)', 2);
  }
  return out;
}
