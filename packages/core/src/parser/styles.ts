/** `style`, `classDef` and the look keys (`icon`, `badge`, `size`, `accent`). */
import { ChartErrorCode } from '../errors.js';
import type { FlowNode, NodeLook, NodeShape } from '../model.js';
import { Diagnostics } from './common.js';
import { isLookKey, lookHint, lookValue, LOOK_KEYS, type LookKey } from '../icons/values.js';

/**
 * Splits on commas outside brackets, so `fill:rgb(255,0,0)` stays whole.
 * Text with unbalanced brackets is split on every comma.
 */
export function splitStyleParts(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length && depth >= 0; i++) {
    const ch = text[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === ',' && depth === 0) {
      out.push(text.slice(start, i));
      start = i + 1;
    }
  }
  if (depth !== 0) return text.split(',');
  out.push(text.slice(start));
  return out;
}

export function parseStyleList(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of splitStyleParts(text)) {
    const colon = part.indexOf(':');
    if (colon <= 0) continue;
    const key = part.slice(0, colon).trim();
    const value = part.slice(colon + 1).trim().replace(/;$/, '');
    if (/^[a-z-]+$/i.test(key) && value) out[key] = value;
  }
  return out;
}

/** Accepted look settings of one `classDef` or `style` target, with the line that set each. */
export type LookDecls = Map<LookKey, { value: string; line: number }>;

/** Records the accepted look settings of a declaration and warns about the others. */
export function readLook(into: Map<string, LookDecls>, name: string, style: Record<string, string>, line: number, warned: Set<string>, diags: Diagnostics): void {
  for (const [key, raw] of Object.entries(style)) {
    if (!isLookKey(key)) continue;
    const value = lookValue(key, raw);
    if (value !== null) {
      const decls: LookDecls = into.get(name) ?? new Map();
      decls.set(key, { value, line });
      into.set(name, decls);
    } else if (!warned.has(`${line} ${key}`)) {
      warned.add(`${line} ${key}`);
      diags.warn(ChartErrorCode.BAD_LOOK, line, `Unknown ${key} "${raw}"`, lookHint(key));
    }
  }
}

/** Shapes that can carry an icon or a badge. */
const ICON_SHAPES: ReadonlySet<NodeShape> = new Set(['rect', 'round']);

/** Applies classes in order, then the node's own `style`. */
export function resolveLooks(nodes: Iterable<FlowNode>, classLooks: Map<string, LookDecls>, nodeLooks: Map<string, LookDecls>, diags: Diagnostics): void {
  for (const node of nodes) {
    const sources = [...node.classes.map((c) => classLooks.get(c)), nodeLooks.get(node.id)];
    const found: LookDecls = new Map();
    for (const decls of sources) for (const [key, d] of decls ?? []) found.set(key, d);
    const look: Record<string, string> = {};
    for (const key of LOOK_KEYS) {
      const d = found.get(key);
      if (!d) continue;
      if ((key === 'icon' || key === 'badge') && !ICON_SHAPES.has(node.shape)) {
        diags.warn(ChartErrorCode.BAD_LOOK, d.line, `${key} is not drawn on "${node.id}": only rectangle and rounded boxes can have one`);
        continue;
      }
      look[key] = d.value;
    }
    if (Object.keys(look).length > 0) node.look = look as NodeLook;
  }
}
