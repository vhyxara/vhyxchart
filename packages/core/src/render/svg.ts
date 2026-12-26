import type { Diagram, Step } from '../model.js';
import type { FlowLayout, Layout } from '../layout/types.js';
import type { Frame } from '../timeline/index.js';
import { baseCss, BUILTIN_CLASSES } from './theme.js';
import { classicLookCss } from './look.js';
import { isNeon, neonFor } from '../looks/slot.js';
import { renderArrayStructure, renderArrayDynamic } from './array.js';
import { scope, flowScopedCss, renderFlowStructure, renderFlowDynamic } from './flow.js';
import { markers } from './markers.js';
import type { RenderOptions } from './options.js';
import { renderSequenceStructure, renderSequenceDynamic } from './sequence.js';
import { esc, n2, hashId } from './text.js';
export { notePosition } from './flow.js';
export { type RenderOptions, type RenderHooks } from './options.js';
export { shapeMarkup, styleDecl } from './shapes.js';
export { esc, hashId, textBlock } from './text.js';

function scenarioHasBottomText(d: Diagram): boolean {
  const visit = (s: Step): boolean =>
    s.kind === 'caption' || (s.kind === 'note' && (d.kind === 'array' || !s.target)) || (s.kind === 'parallel' && s.steps.some(visit));
  return d.scenarios.some((sc) => sc.steps.some(visit));
}

/** Extra height reserved under the diagram for captions and global notes. */
export function bottomBand(d: Diagram, l?: Layout): number {
  if (d.kind === 'sequence' || !scenarioHasBottomText(d)) return 0;
  // With a layout at hand, what was laid out decides; it may differ from what is registered now.
  return (l ? l.kind === 'flow' && l.look === 'neon' : isNeon(d)) ? 80 : 44;
}

// ── Flow ─────────────────────────────────────────────────

/** A frame with nothing happening. */
export function emptyFrame(): Frame {
  return { time: 0, stepIndex: -1, nodeStates: {}, pulses: {}, activeEdges: {}, visitedEdges: {}, tokens: [], notes: [], messages: {}, revealed: {} };
}

/**
 * Dynamic (per-frame) markup: tokens, notes, moving array values, pointers,
 * caption. The live player replaces only this layer every animation frame.
 */
export function renderDynamic(diagram: Diagram, l: Layout, frame: Frame): string {
  const band = bottomBand(diagram, l);
  let out = '';
  const neon = l.kind === 'flow' && l.look === 'neon';
  if (l.kind === 'flow') out += neon ? neonFor().renderNeonDynamic(l, frame, band) : renderFlowDynamic(l, frame, band);
  else if (l.kind === 'sequence') out += renderSequenceDynamic(l, frame);
  else out += renderArrayDynamic(l, frame, band);
  if (frame.caption && l.kind !== 'sequence') {
    out += `<text class="vc-caption" x="${n2(l.width / 2)}" y="${n2(l.height + band - (neon ? 30 : 14))}">${esc(frame.caption)}</text>`;
  }
  return out;
}

/** Full viewBox height including the caption band. */
export function viewHeight(diagram: Diagram, l: Layout): number {
  return l.height + bottomBand(diagram, l);
}

/** Whether a diagram uses `look: neon` or any node look setting. */
function usesLook(d: Diagram, neon: boolean): boolean {
  return d.kind === 'flow' && (neon || d.nodes.some((n) => n.look !== undefined));
}

function aspectRatio(aspect: number | string | undefined): number | null {
  let ratio: number | undefined;
  if (typeof aspect === 'number') ratio = aspect;
  else if (typeof aspect === 'string') {
    const m = /^\s*(\d+(?:\.\d+)?)\s*[:/]\s*(\d+(?:\.\d+)?)\s*$/.exec(aspect);
    if (m) ratio = Number(m[1]) / Number(m[2]);
  }
  return ratio !== undefined && Number.isFinite(ratio) && ratio > 0 ? ratio : null;
}

/**
 * Renders a complete, standalone SVG string. Works in Node and browsers.
 * With `frame`, draws that exact instant; without, draws the structure
 * (plus ambient edge flow when the diagram has no scenarios).
 *
 * @example
 * const svg = renderSvg(diagram, layout(diagram), { theme: 'dark' });
 */
export function renderSvg(diagram: Diagram, l: Layout, options: RenderOptions = {}): string {
  const neon = diagram.kind === 'flow' && l.kind === 'flow' && l.look === 'neon';
  const look = usesLook(diagram, neon);
  const theme = neon ? 'dark' : (options.theme ?? diagram.config.theme);
  // Drawings that differ in anything, the theme too, must differ in id: rules and arrow heads are found by it.
  const id = options.id ?? hashId(JSON.stringify([diagram, l, theme]));
  const height = viewHeight(diagram, l);
  const ambient = !neon && (options.ambient ?? (diagram.kind === 'flow' && diagram.scenarios.length === 0 && diagram.config.ambient));
  const title = diagram.config.title;
  const cls = `vc vc-${diagram.kind}${neon ? ' vc-neon' : ''}${ambient ? ' vc-ambient' : ''}`;
  const ratio = aspectRatio(options.aspect);
  const fullW = ratio === null ? l.width : Math.max(l.width, height * ratio);
  const fullH = ratio === null ? height : Math.max(height, l.width / ratio);
  const x0 = n2((l.width - fullW) / 2);
  const y0 = n2((height - fullH) / 2);
  let out = `<svg xmlns="http://www.w3.org/2000/svg" class="${cls}" data-vc-id="${id}" data-vc-theme="${theme}" viewBox="${x0} ${y0} ${n2(fullW)} ${n2(fullH)}" width="${n2(fullW)}" height="${n2(fullH)}" role="img" aria-label="${esc(title ?? `${diagram.kind} diagram`)}">`;
  if (title) out += `<title>${esc(title)}</title>`;
  if (options.includeStyle !== false) {
    let css = baseCss(neon);
    if (diagram.kind === 'flow') {
      // Accent rules come first, so explicit `classDef` / `style` colours still win.
      if (look && !neon) css += classicLookCss(diagram, scope(id, false));
      css += flowScopedCss(diagram, scope(id, neon));
      if (neon) css += neonFor().neonCss(scope(id, true), (l as FlowLayout).horizontal);
    }
    out += `<style>${css}</style>`;
  }
  if (!neon) out += markers(id, l.kind === 'sequence' && !!(options.frame || options.hooks));
  if (neon || options.background !== false) out += `<rect class="vc-bg" x="${x0}" y="${y0}" width="${n2(fullW)}" height="${n2(fullH)}" rx="0"/>`;
  if (title) out += `<text class="vc-title" x="${n2(l.width / 2)}" y="${neon ? 52 : 24}">${esc(title)}</text>`;
  if (neon && l.kind === 'flow' && diagram.kind === 'flow') out += neonFor().renderNeonStructure(diagram, l, id, height, options.frame, options.hooks);
  else if (l.kind === 'flow' && diagram.kind === 'flow') out += renderFlowStructure(diagram, l, id, options.frame, options.hooks);
  else if (l.kind === 'sequence' && diagram.kind === 'sequence') out += renderSequenceStructure(l, id, diagram.autonumber, options.frame, options.hooks);
  else if (l.kind === 'array') out += renderArrayStructure(l, options.frame, options.hooks);
  const dynamic = options.frame
    ? renderDynamic(diagram, l, options.frame)
    : l.kind === 'array' && !options.hooks
      ? renderArrayDynamic(l, emptyFrame(), 0)
      : '';
  out += `<g class="vc-dynamic">${dynamic}</g>`;
  out += options.extra ?? '';
  out += '</svg>';
  return out;
}

export { BUILTIN_CLASSES };
