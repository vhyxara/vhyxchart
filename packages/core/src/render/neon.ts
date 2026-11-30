/**
 * Drawing for `look: neon`: a dark canvas, gradient boxes with a quiet glow,
 * and straight coloured lines. Activity is drawn by extra elements whose
 * opacity comes from the frame. No CSS animation or transition is involved, so
 * the player, a still frame and the animated export look the same.
 *
 * Every filter gives its area in drawing units: a filter sized from the
 * bounding box of a straight line has no area and would hide the line.
 */
import type { EdgeHead, FlowDiagram, NodeState, Step } from '../model.js';
import type { FlowLayout, LaidOutEdge, LaidOutNode } from '../layout/types.js';
import { pointAt, reverseRoute, routeToPath, trimEnd, type Route } from '../layout/geometry.js';
import { isBoxShape, lookBox, NEON_SIZES } from '../layout/look-box.js';
import { NEON, neonSpace, TITLE_ICON_GAP } from '../layout/neon.js';
import { TITLE_DROP } from '../layout/neon-frames.js';
import { measure } from '../layout/text.js';
import { groupLook, iconMarkup, neonColor, NEON_ACCENTS } from '../look.js';
import type { Frame } from '../timeline/index.js';
import { esc, notePosition, shapeMarkup, styleDecl, textBlock, type RenderHooks } from './svg.js';

const n2 = (x: number): string => String(Math.round(x * 100) / 100);
const n3 = (x: number): string => String(Math.round(x * 1000) / 1000);
const PURPLE = '#8b5cf6';
const RADIUS = { main: 44, normal: 26, small: 14 } as const;

export function neonCss(id: string, horizontal: boolean): string {
  const text = neonSpace(horizontal).text;
  const s = `[data-vc-id="${id}"]`;
  return (
    // Outranks the theme variables, so the canvas is the same in every host.
    `.vc.vc-neon${s}{--vc-bg:#020204;--vc-fg:#f8fafc;--vc-muted:#a8b3c7;--vc-node-text:#f8fafc;--vc-node-stroke:#3b4252;--vc-group-fill:#94a3b814;--vc-group-stroke:#64748b;--vc-group-text:#cbd5e1}` +
    `${s} .vc-group>rect{stroke-width:2.4}` +
    `.vc.vc-neon${s} *{transition:none;animation:none}` +
    `${s} .vc-title{font-size:34px}` +
    `${s} .vc-caption{font-size:30px}` +
    `${s} .vc-note text{font-size:${text}px}` +
    `${s} .vc-group>text{font-size:${text}px}` +
    `${s} .vc-nx-label text{font-size:${text}px;fill:#cbd5e1}`
  );
}

/** A kind of glow around a box: its accent (active and pulses) or a state colour. */
export type GlowChannel = 'accent' | 'done' | 'warn' | 'error';

const STATE_GLOW: ReadonlyArray<readonly [Exclude<GlowChannel, 'accent'>, string]> = [
  ['done', '#34d399'],
  ['warn', '#fbbf24'],
  ['error', '#f87171'],
];

/**
 * How strongly each part of a node glows at a frame. The renderer, the player
 * and the animated export all take their values from here.
 */
export function neonNodeLevel(frame: Frame | undefined, id: string): { glow: Record<GlowChannel, number>; opacity: number } {
  const state: NodeState | undefined = frame?.nodeStates[id];
  const risen = frame?.nodeGlow?.[id] ?? 1;
  const of = (s: NodeState): number => (state === s ? risen : 0);
  return {
    glow: { accent: Math.max(of('active'), frame?.pulses[id] ?? 0), done: of('done'), warn: of('warn'), error: of('error') },
    opacity: state === 'skipped' ? 0.4 : 1,
  };
}

/** How strongly an edge glows at a frame. */
export function neonEdgeLevel(frame: Frame | undefined, id: string): number {
  return frame?.edgeGlow?.[id] ?? (frame?.activeEdges[id] ? 1 : frame?.visitedEdges[id] ? 0.5 : 0);
}

/** The state glows a diagram's scenarios (or this frame) can ask of each node. */
function channelsOf(d: FlowDiagram, frame?: Frame): Map<string, Set<NodeState>> {
  const out = new Map<string, Set<NodeState>>();
  const add = (id: string, state: NodeState): void => {
    out.set(id, (out.get(id) ?? new Set()).add(state));
  };
  const visit = (step: Step): void => {
    if (step.kind === 'state') for (const id of step.nodes) add(id, step.state);
    if (step.kind === 'parallel') step.steps.forEach(visit);
  };
  for (const s of d.scenarios) s.steps.forEach(visit);
  for (const [id, state] of Object.entries(frame?.nodeStates ?? {})) add(id, state);
  return out;
}

/** A travelling token: a white dot in a halo of the line's colour. */
export function neonToken(color: string, label: string | undefined, transform: string, font: number, extra = ''): string {
  let out = `<g class="vc-token"${transform}><circle r="22" style="fill:${color};opacity:.42"/><circle r="11" style="fill:#ffffff"/>`;
  if (label) {
    const w = measure(label, font, 600).width + 28;
    out += `<g class="vc-token-label"><rect x="${n2(-w / 2)}" y="-66" width="${n2(w)}" height="40" rx="20" style="fill:${color}"/><text x="0" y="-46" style="font-size:${font}px;font-weight:600;fill:#04070d">${esc(label)}</text></g>`;
  }
  return `${out}${extra}</g>`;
}

/** The colour of everything that belongs to an edge: that of the box it points to. */
export function neonEdgeColor(l: FlowLayout, edgeId: string): string {
  const to = l.edges.find((e) => e.id === edgeId)?.to;
  return neonColor(l.nodes.find((n) => n.id === to)?.node);
}

/** Tokens and notes of one frame. */
export function renderNeonDynamic(l: FlowLayout, frame: Frame, band: number): string {
  let out = '';
  const font = neonSpace(l.horizontal).text;
  for (const tk of frame.tokens) {
    const edge = l.edges.find((e) => e.id === tk.edgeId);
    if (!edge) continue;
    const p = pointAt(edge.route, tk.reverse ? 1 - tk.progress : tk.progress);
    out += neonToken(neonEdgeColor(l, tk.edgeId), tk.label, ` transform="translate(${n2(p.x)},${n2(p.y)})"`, font);
  }
  for (const note of frame.notes) {
    const box = measure(note.text, font, 440);
    const w = box.width + 32;
    const h = box.height + 22;
    const pos = notePosition(l, note.target, w, h, band);
    out += `<g class="vc-note" opacity="${n2(note.opacity)}"><rect x="${n2(pos.x)}" y="${n2(pos.y)}" width="${n2(w)}" height="${n2(h)}" rx="10"/>${textBlock(box.lines, pos.x + w / 2, pos.y + h / 2, 32)}</g>`;
  }
  return out;
}

/** A blur whose area is given in drawing units. */
function blur(id: string, x: number, y: number, width: number, height: number, deviation: number): string {
  return `<filter id="${id}" filterUnits="userSpaceOnUse" x="${n2(x)}" y="${n2(y)}" width="${n2(width)}" height="${n2(height)}" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${deviation}"/></filter>`;
}

/** The resolved `classDef` and `style` colours of a node, which override the look. */
function userStyle(d: FlowDiagram, n: LaidOutNode): string {
  let style: Record<string, string> = {};
  for (const c of n.node.classes) if (Object.prototype.hasOwnProperty.call(d.classDefs, c)) style = { ...style, ...d.classDefs[c] };
  const decl = styleDecl({ ...style, ...n.node.style });
  // `color` belongs to the text, which CSS already handles.
  return decl
    .split(';')
    .filter((x) => x && !x.startsWith('color:') && !x.startsWith('font-'))
    .join(';');
}

function neonNode(
  d: FlowDiagram,
  n: LaidOutNode,
  id: string,
  colour: (c: string) => number,
  filter: (w: number, h: number) => number,
  states: ReadonlySet<NodeState>,
  frame: Frame | undefined,
  hooks: RenderHooks | undefined,
  flat: boolean,
): string {
  const look = n.node.look;
  const color = neonColor(n.node);
  const k = colour(color);
  const box = isBoxShape(n.shape) ? lookBox(n.node, true, n.width, flat) : undefined;
  const size = box?.size ?? 'normal';
  const small = size === 'small';
  const w = n.width;
  const h = n.height;
  const outline = (style: string, inset = 0): string =>
    box
      ? `<rect x="${n2(-w / 2 + inset)}" y="${n2(-h / 2 + inset)}" width="${n2(w - inset * 2)}" height="${n2(h - inset * 2)}" rx="${RADIUS[size] - inset}" style="${style}"/>`
      : `<g style="${style}">${shapeMarkup(n, 'vc-nx-shape')}</g>`;
  const f = filter(w, h);
  const level = neonNodeLevel(frame, n.id);
  const channels: Array<readonly [GlowChannel, string]> = [...STATE_GLOW.filter(([s]) => states.has(s)), ['accent', color]];
  const lit = (inner: string): string =>
    channels
      .map(([channel, c]) => `<g class="vc-nx-lit" data-vc-glow="${channel}" color="${c}" opacity="${n3(level.glow[channel])}">${inner}${hooks?.glow?.(n.id, channel) ?? ''}</g>`)
      .join('');

  // Quiet glow: around gradient boxes, and faintly around small ones.
  let out = small
    ? `<g opacity="0.2">${outline(`fill:none;stroke:${color};stroke-width:5;filter:url(#${id}-fq${f})`)}</g>`
    : `<g opacity="0.55">${outline(`fill:none;stroke:url(#${id}-g${k});stroke-width:7;filter:url(#${id}-fq${f})`)}</g>`;
  out += lit(outline(`fill:none;stroke:currentColor;stroke-width:10;filter:url(#${id}-fl${f})`));
  const own = userStyle(d, n);
  const base = small ? 'fill:#0b0d12;stroke:#2f3541;stroke-width:2' : `fill:#06080e;stroke:url(#${id}-g${k});stroke-width:2.6`;
  out += outline(own ? `${base};${own}` : base);
  if (!small && box) {
    // Depth: a sheen from the top left, a purple one from the bottom right, then the dots.
    out += outline(`fill:url(#${id}-ha${k});stroke:none`, 2);
    out += outline(`fill:url(#${id}-hb${k});stroke:none`, 2);
    out += outline(`fill:url(#${id}-d${size === 'main' ? 's' : 'f'}${k});stroke:none`, 8);
  }
  out += lit(outline('fill:currentColor;fill-opacity:.1;stroke:currentColor;stroke-width:2.8'));
  out += hooks?.node?.(n.id) ?? '';
  // The large icon gets a finer stroke, so it does not look heavier than the others.
  if (box?.icon && look?.icon) out += iconMarkup(look.icon, box.icon.x, box.icon.y, box.icon.size, color, size === 'main' ? 1.45 : 1.7);
  if (box?.plate) {
    const p = box.plate;
    out += `<rect x="${n2(p.x)}" y="${n2(p.y)}" width="${n2(p.width)}" height="${n2(p.height)}" rx="16" style="fill:#0e1118;stroke:#2a303d;stroke-width:1.6"/>`;
  }
  const text = box?.text ?? { x: 0, y: 0, anchor: 'middle' };
  const font = box?.fontSize ?? NEON_SIZES.normal.font;
  out += textBlock(n.lines, text.x, text.y, box?.lineHeight ?? NEON_SIZES.normal.line).replace('<text', `<text style="font-size:${font}px;font-weight:400;text-anchor:${text.anchor}"`);
  if (box?.badge && look?.badge) {
    const { x, y, size: s } = box.badge;
    out += `<rect class="vc-badge" x="${n2(x - s / 2)}" y="${n2(y - s / 2)}" width="${s}" height="${s}" rx="${n2(s / 7)}" style="fill:${color}"/>`;
    out += iconMarkup(look.badge, x - s * 0.36, y - s * 0.36, s * 0.72, '#ffffff', 2);
  }
  return out;
}

/** A head at the end of `route`, and how much of the line it replaces. */
function head(kind: EdgeHead, route: Route, color: string): { markup: string; trim: number } {
  const gap = NEON.arrowGap;
  // The tip sits on the line itself, also where the line is a curve.
  const shortened = kind === 'none' ? [] : trimEnd(route, gap).segments;
  const last = shortened[shortened.length - 1];
  if (!last) return { markup: '', trim: 0 };
  const from = Math.hypot(last.p1.x - last.c2.x, last.p1.y - last.c2.y) > 0.01 ? last.c2 : last.p0;
  const len = Math.hypot(last.p1.x - from.x, last.p1.y - from.y) || 1;
  const ux = (last.p1.x - from.x) / len;
  const uy = (last.p1.y - from.y) / len;
  const at = (back: number, side: number): string => `${n2(last.p1.x - ux * back - uy * side)},${n2(last.p1.y - uy * back + ux * side)}`;
  const length = NEON.arrowLength;
  if (kind === 'arrow') {
    return { markup: `<path d="M${at(0, 0)}L${at(length, 17)}L${at(length, -17)}z" style="fill:${color};stroke:none"/>`, trim: gap + length - 2 };
  }
  if (kind === 'circle') {
    const [cx, cy] = at(9, 0).split(',');
    return { markup: `<circle cx="${cx}" cy="${cy}" r="9" style="fill:${color};stroke:none"/>`, trim: gap + 17 };
  }
  return {
    markup: `<path d="M${at(0, 9)}L${at(18, -9)}M${at(0, -9)}L${at(18, 9)}" style="fill:none;stroke:${color};stroke-width:3.5;stroke-linecap:round"/>`,
    trim: gap + 9,
  };
}

/** The visible line of an edge and its heads. `e.route` still runs box to box. */
function drawnEdge(e: LaidOutEdge, color: string): { path: string; heads: string } {
  const end = head(e.edge.head, e.route, color);
  const start = head(e.edge.tail, reverseRoute(e.route), color);
  let route = e.route;
  if (end.trim) route = trimEnd(route, end.trim);
  if (start.trim) route = reverseRoute(trimEnd(reverseRoute(route), start.trim));
  return { path: routeToPath(route), heads: end.markup + start.markup };
}

export function renderNeonStructure(d: FlowDiagram, l: FlowLayout, id: string, height: number, frame?: Frame, hooks?: RenderHooks): string {
  const colours: string[] = [];
  const colour = (c: string): number => {
    const i = colours.indexOf(c);
    return i >= 0 ? i : colours.push(c) - 1;
  };
  const sizes: Array<[number, number]> = [];
  const filter = (w: number, h: number): number => {
    const i = sizes.findIndex((s) => s[0] === w && s[1] === h);
    return i >= 0 ? i : sizes.push([w, h]) - 1;
  };

  let groups = '<g class="vc-groups">';
  for (const g of l.groups) {
    const cls = g.classes.map((c) => ` vc-c-${esc(c)}`).join('');
    const { color, icon } = groupLook(g.classes, d.classDefs);
    const font = neonSpace(l.horizontal).text;
    let at = g.titleX ?? g.rect.x + 20;
    const middle = g.rect.y + TITLE_DROP;
    // The accent goes through the theme's variables, so the frame's own rules still apply.
    const tint = color ? ` style="--vc-group-fill:${color}14;--vc-group-stroke:${color};--vc-group-text:${color}"` : '';
    const mark = icon ? iconMarkup(icon, at, middle - font / 2, font, color ?? '#cbd5e1', 2) : '';
    if (icon) at += font + TITLE_ICON_GAP;
    groups += `<g class="vc-group${cls}" data-vc-group="${esc(g.id)}"${tint}><rect x="${n2(g.rect.x)}" y="${n2(g.rect.y)}" width="${n2(g.rect.width)}" height="${n2(g.rect.height)}" rx="18"/>${mark}<text x="${n2(at)}" y="${n2(middle)}">${esc(g.label)}</text></g>`;
  }
  groups += '</g>';

  let glow = '';
  let plain = '';
  let lit = '';
  let labels = '';
  const edgeFilters: string[] = [];
  l.edges.forEach((e, i) => {
    if (e.edge.stroke === 'invisible') return;
    const color = neonEdgeColor(l, e.id);
    const { path, heads } = drawnEdge(e, color);
    const width = e.edge.stroke === 'thick' ? 6 : 3.2;
    const dash = e.edge.stroke === 'dotted' ? ';stroke-dasharray:2 10' : '';
    const line = (w: number, extra = ''): string =>
      `<path d="${path}" style="fill:none;stroke:${color};stroke-width:${n2(w)};stroke-linecap:round${dash}${extra}"/>`;
    const active = frame?.activeEdges[e.id] ? ' data-active=""' : '';
    const visited = frame?.visitedEdges[e.id] ? ' data-visited=""' : '';
    glow += line(width + 5);
    plain += `<g class="vc-edge" data-vc-edge="${esc(e.id)}" data-stroke="${e.edge.stroke}"${active}${visited}>${line(width)}${heads}</g>`;
    if (e.label) {
      // Labels sit above the lit lines, so activity never covers the words.
      const lb = e.label;
      labels += `<g class="vc-nx-label"><rect x="${n2(lb.x - lb.width / 2)}" y="${n2(lb.y - lb.height / 2)}" width="${n2(lb.width)}" height="${n2(lb.height)}" rx="8" style="fill:#0b0d12;stroke:#2b303b"/>${textBlock(lb.lines, lb.x, lb.y, 32)}</g>`;
    }
    const xs = e.route.segments.flatMap((s) => [s.p0.x, s.c1.x, s.c2.x, s.p1.x]);
    const ys = e.route.segments.flatMap((s) => [s.p0.y, s.c1.y, s.c2.y, s.p1.y]);
    const pad = 60;
    const x = Math.min(...xs) - pad;
    const y = Math.min(...ys) - pad;
    edgeFilters.push(blur(`${id}-fe${i}`, x, y, Math.max(...xs) - x + pad, Math.max(...ys) - y + pad, 5));
    lit += `<g class="vc-nx-edge-lit" data-vc-lit="${esc(e.id)}" opacity="${n3(neonEdgeLevel(frame, e.id))}">${line(width + 5.8, `;filter:url(#${id}-fe${i})`)}${line(width + 0.4)}<path d="${path}" style="fill:none;stroke:#ffffff;stroke-width:1;stroke-linecap:round;opacity:.85${dash}"/>${heads}${hooks?.lit?.(e.id) ?? ''}</g>`;
  });

  const states = channelsOf(d, frame);
  let nodes = '';
  for (const n of l.nodes) {
    const classes = n.node.classes.map((c) => ` vc-c-${esc(c)}`).join('');
    const state = frame?.nodeStates[n.id];
    const { opacity } = neonNodeLevel(frame, n.id);
    nodes += `<g class="vc-node${classes}" data-vc-node="${esc(n.id)}"${state && state !== 'idle' ? ` data-state="${state}"` : ''}${opacity < 1 ? ` opacity="${opacity}"` : ''} transform="translate(${n2(n.x)},${n2(n.y)})">`;
    nodes += neonNode(d, n, id, colour, filter, states.get(n.id) ?? new Set(), frame, hooks, !l.horizontal);
    nodes += '</g>';
  }

  let defs = '<defs>';
  colours.forEach((c, k) => {
    const to = c === PURPLE ? (NEON_ACCENTS.get('blue') as string) : PURPLE;
    defs += `<linearGradient id="${id}-g${k}" x1="0" y1="0.25" x2="1" y2="0.75"><stop offset="0" stop-color="${c}"/><stop offset="0.3" stop-color="${c}"/><stop offset="1" stop-color="${to}"/></linearGradient>`;
    for (const [name, cx, cy, radius, tint, strength] of [['a', 0.12, 0, 0.95, c, 0.24], ['b', 0.95, 1, 0.75, to, 0.17]] as const) {
      defs += `<radialGradient id="${id}-h${name}${k}" cx="${cx}" cy="${cy}" r="${radius}"><stop offset="0" stop-color="${tint}" stop-opacity="${strength}"/><stop offset="0.5" stop-color="${tint}" stop-opacity="${n3(strength / 4)}"/><stop offset="1" stop-color="${tint}" stop-opacity="0"/></radialGradient>`;
    }
    for (const [name, opacity] of [['s', 0.6], ['f', 0.28]] as const) {
      defs += `<pattern id="${id}-d${name}${k}" patternUnits="userSpaceOnUse" x="-13" y="-13" width="26" height="26"><circle cx="13" cy="13" r="1.5" fill="${c}" opacity="${opacity}"/></pattern>`;
    }
  });
  sizes.forEach(([w, h], f) => {
    for (const [name, deviation] of [['q', 8], ['l', 8]] as const) {
      const pad = deviation * 4;
      defs += blur(`${id}-f${name}${f}`, -w / 2 - pad, -h / 2 - pad, w + pad * 2, h + pad * 2, deviation);
    }
  });
  defs += blur(`${id}-fg`, 0, 0, l.width, height, 6);
  defs += `${edgeFilters.join('')}</defs>`;

  return `${defs}${groups}<g class="vc-nx-edge-glow" opacity="0.5" style="filter:url(#${id}-fg)">${glow}</g><g class="vc-edges">${plain}</g><g class="vc-nx-lit-edges">${lit}</g><g class="vc-nx-labels">${labels}</g><g class="vc-nodes">${nodes}</g>`;
}
