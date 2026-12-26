/** The outlines of boxes, and the styles a file may give them. */
import type { LaidOutNode } from '../layout/types.js';
import { n2 } from './text.js';

/** Shape outline centred on (0,0). The main element gets class `vc-shape` (or `cls`). */
export function shapeMarkup(node: Pick<LaidOutNode, 'shape' | 'width' | 'height'>, cls = 'vc-shape'): string {
  const w = node.width;
  const h = node.height;
  const x = -w / 2;
  const y = -h / 2;
  switch (node.shape) {
    case 'round':
      return `<rect class="${cls}" x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}" rx="12"/>`;
    case 'stadium':
      return `<rect class="${cls}" x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}" rx="${n2(h / 2)}"/>`;
    case 'subroutine':
      return `<rect class="${cls}" x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}" rx="3"/><path class="vc-deco" d="M${n2(x + 8)},${n2(y)}v${n2(h)}M${n2(-x - 8)},${n2(y)}v${n2(h)}" style="stroke:var(--vc-node-stroke);fill:none"/>`;
    case 'cylinder': {
      const ry = 7;
      return `<path class="${cls}" d="M${n2(x)},${n2(y + ry)}a${n2(w / 2)},${ry} 0 0,1 ${n2(w)},0v${n2(h - ry * 2)}a${n2(w / 2)},${ry} 0 0,1 ${n2(-w)},0z"/><path d="M${n2(x)},${n2(y + ry)}a${n2(w / 2)},${ry} 0 0,0 ${n2(w)},0" style="fill:none;stroke:var(--vc-node-stroke);stroke-width:1.5"/>`;
    }
    case 'circle':
      return `<circle class="${cls}" r="${n2(w / 2)}"/>`;
    case 'doublecircle':
      return `<circle class="${cls}" r="${n2(w / 2)}"/><circle r="${n2(w / 2 - 5)}" style="fill:none;stroke:var(--vc-node-stroke);stroke-width:1.5"/>`;
    case 'diamond':
      return `<path class="${cls}" d="M0,${n2(y)}L${n2(-x)},0L0,${n2(-y)}L${n2(x)},0z"/>`;
    case 'hexagon': {
      const k = 14;
      return `<path class="${cls}" d="M${n2(x + k)},${n2(y)}H${n2(-x - k)}L${n2(-x)},0L${n2(-x - k)},${n2(-y)}H${n2(x + k)}L${n2(x)},0z"/>`;
    }
    case 'parallelogram':
      return `<path class="${cls}" d="M${n2(x + 14)},${n2(y)}H${n2(-x)}L${n2(-x - 14)},${n2(-y)}H${n2(x)}z"/>`;
    case 'parallelogram-alt':
      return `<path class="${cls}" d="M${n2(x)},${n2(y)}H${n2(-x - 14)}L${n2(-x)},${n2(-y)}H${n2(x + 14)}z"/>`;
    case 'trapezoid':
      return `<path class="${cls}" d="M${n2(x + 14)},${n2(y)}H${n2(-x - 14)}L${n2(-x)},${n2(-y)}H${n2(x)}z"/>`;
    case 'trapezoid-alt':
      return `<path class="${cls}" d="M${n2(x)},${n2(y)}H${n2(-x)}L${n2(-x - 14)},${n2(-y)}H${n2(x + 14)}z"/>`;
    case 'asymmetric':
      return `<path class="${cls}" d="M${n2(x)},${n2(y)}H${n2(-x)}V${n2(-y)}H${n2(x)}L${n2(x + 12)},0z"/>`;
    case 'start':
      return `<circle class="${cls} vc-start" r="${n2(w / 2)}"/>`;
    case 'end':
      return `<circle class="${cls} vc-end-outer" r="${n2(w / 2)}"/><circle class="vc-end-inner" r="${n2(w / 2 - 4)}"/>`;
    case 'rect':
    default:
      return `<rect class="${cls}" x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}" rx="6"/>`;
  }
}

/** The allowed CSS declarations of a `classDef` / `style` record. */
export function styleDecl(style: Record<string, string>): string {
  const allowed = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'color', 'opacity', 'font-weight', 'font-style'];
  return Object.entries(style)
    .filter(([k, v]) => allowed.includes(k) && /^[#\w\s.,%()-]+$/.test(v))
    .map(([k, v]) => `${k}:${v}`)
    .join(';');
}
