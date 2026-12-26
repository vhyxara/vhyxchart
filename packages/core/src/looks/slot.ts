/**
 * The one optional look. The engine draws plain on its own; neon is added by
 * `registerLook(neon)` from `@vhyxchart/core/neon`, so that a bundle without that
 * call holds none of its code.
 */
import { ChartErrorCode, type Diagnostic } from '../errors.js';
import type { Diagram } from '../model.js';
import type { neonParts } from './neon/animate.js';
import type { layoutNeon, neonNodeSize } from './neon/layout.js';
import type { neonCss, neonEdgeLevel, neonNodeLevel, renderNeonDynamic, renderNeonStructure } from './neon/render.js';

export interface NeonLook {
  layoutNeon: typeof layoutNeon;
  neonNodeSize: typeof neonNodeSize;
  neonCss: typeof neonCss;
  renderNeonStructure: typeof renderNeonStructure;
  renderNeonDynamic: typeof renderNeonDynamic;
  neonParts: typeof neonParts;
  neonNodeLevel: typeof neonNodeLevel;
  neonEdgeLevel: typeof neonEdgeLevel;
}

export const slot: { neon?: NeonLook } = {};

export function registerLook(look: NeonLook): void {
  slot.neon = look;
}

const asksForNeon = (d: Diagram): boolean => d.kind === 'flow' && d.config.look === 'neon';

/** Whether this diagram is drawn neon: it asks for it, and the look is registered. */
export const isNeon = (d: Diagram): boolean => asksForNeon(d) && slot.neon !== undefined;

/**
 * The look that draws a layout which was made neon. A layout can be made in one
 * place (a server, a worker) and drawn in another, which must register it too.
 */
export function neonFor(): NeonLook {
  if (!slot.neon) throw new Error(`VhyxChart: this layout was made with "look: neon", which is not registered here. Add: ${HOW}`);
  return slot.neon;
}

const HOW = "import { neon, registerLook } from '@vhyxchart/core/neon' (in React, from '@vhyxchart/react/neon'); registerLook(neon);";

let said = false;

/**
 * The warning for a diagram that asks for neon while it is not registered, or
 * null. It is also written to the console, once, since not every caller shows diagnostics.
 */
export function missingLook(d: Diagram): Diagnostic | null {
  if (!asksForNeon(d) || slot.neon) return null;
  const message = '"look: neon" is not registered, so the diagram is drawn plain';
  if (!said) console.warn(`VhyxChart: ${message}. Add: ${HOW}`);
  said = true;
  return { code: ChartErrorCode.LOOK_NOT_REGISTERED, message, line: 1, severity: 'warning', suggestion: HOW };
}
