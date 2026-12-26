/**
 * Look settings of a flow node (`icon`, `badge`, `size`, `accent`), written in
 * `classDef` / `class` / `style` lines. Only listed values or hex colours are
 * accepted, so nothing else from the source can reach the SVG through them.
 */
import { ICONS } from './drawings.generated.js';
import type { FlowNode, NodeSizeName } from '../model.js';

/** The look keys, in the order they are applied. */
export const LOOK_KEYS = ['icon', 'badge', 'size', 'accent'] as const;
export type LookKey = (typeof LOOK_KEYS)[number];

/** Named accents on the dark neon canvas. */
export const NEON_ACCENTS: ReadonlyMap<string, string> = new Map([
  ['blue', '#14b4ff'],
  ['purple', '#8b5cf6'],
  ['orange', '#ff9350'],
  ['green', '#34d399'],
  ['red', '#f87171'],
  ['gray', '#8b93a3'],
]);

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const SIZES: ReadonlySet<string> = new Set<NodeSizeName>(['main', 'normal', 'small']);

export function isLookKey(key: string): key is LookKey {
  return (LOOK_KEYS as readonly string[]).includes(key);
}

/** The value to store for a look setting, or null when it is not accepted. */
export function lookValue(key: LookKey, value: string): string | null {
  if (key === 'size') return SIZES.has(value) ? value : null;
  if (key === 'accent') {
    if (NEON_ACCENTS.has(value)) return value;
    if (!HEX.test(value)) return null;
    const h = value.slice(1).toLowerCase();
    return `#${h.length === 3 ? [...h].map((c) => c + c).join('') : h}`;
  }
  return ICONS.has(value) ? value : null;
}

/** What to tell the author when a value is refused. */
export function lookHint(key: LookKey): string {
  if (key === 'size') return 'Use main, normal or small.';
  if (key === 'accent') return `Use ${[...NEON_ACCENTS.keys()].join(', ')}, or a hex colour such as #14b4ff.`;
  return `Built-in icons: ${[...ICONS.keys()].join(', ')}.`;
}

/** The accent a built-in class stands for on the neon canvas, so its meaning is not lost. */
export const CLASS_ACCENTS: ReadonlyMap<string, string> = new Map([
  ['success', 'green'],
  ['done', 'green'],
  ['info', 'blue'],
  ['primary', 'blue'],
  ['warn', 'orange'],
  ['warning', 'orange'],
  ['danger', 'red'],
  ['error', 'red'],
  ['accent', 'purple'],
  ['purple', 'purple'],
  ['muted', 'gray'],
]);

/**
 * Hex colour of a node on the neon canvas: its `accent`, else that of its last
 * built-in class, else blue.
 */
export function neonColor(node: Pick<FlowNode, 'look' | 'classes'> | undefined): string {
  const fromClass = node?.classes.map((c) => CLASS_ACCENTS.get(c)).filter((a) => a !== undefined).pop();
  const accent = node?.look?.accent ?? fromClass ?? 'blue';
  return NEON_ACCENTS.get(accent) ?? accent;
}

/**
 * The `accent` (as a hex colour) and `icon` a group gets from its classes. Only
 * the values a box would accept are used.
 */
export function groupLook(classes: readonly string[], defs: Readonly<Record<string, Record<string, string>>>): { color?: string; icon?: string } {
  const last = (key: LookKey): string | undefined =>
    classes.map((c) => (Object.prototype.hasOwnProperty.call(defs, c) ? lookValue(key, defs[c]?.[key] ?? '') : null)).filter((v) => v !== null).pop();
  const accent = last('accent');
  const icon = last('icon');
  return { ...(accent ? { color: NEON_ACCENTS.get(accent) ?? accent } : {}), ...(icon ? { icon } : {}) };
}

/**
 * Markup of a built-in icon in a square of side `size` whose top-left corner is (x, y).
 * Returns '' for unknown names.
 */
export function iconMarkup(name: string, x: number, y: number, size: number, color: string, strokeWidth = 1.75): string {
  const body = ICONS.get(name);
  if (body === undefined) return '';
  const r = (n: number): number => Math.round(n * 10000) / 10000;
  return `<g class="vc-icon" data-vc-icon="${name}" transform="translate(${r(x)},${r(y)}) scale(${r(size / 24)})" style="color:${color};fill:none;stroke:${color};stroke-width:${strokeWidth};stroke-linecap:round;stroke-linejoin:round">${body}</g>`;
}
