/**
 * The neon look, `@vhyxchart/core/neon`. Register it once, in every place that
 * draws (page, worker, server), before the first drawing:
 *
 *   import { neon, registerLook } from '@vhyxchart/core/neon';
 *   registerLook(neon);
 */
import { neonParts } from './looks/neon/animate.js';
import { layoutNeon, neonNodeSize } from './looks/neon/layout.js';
import { neonCss, neonEdgeLevel, neonNodeLevel, renderNeonDynamic, renderNeonStructure } from './looks/neon/render.js';
import type { NeonLook } from './looks/slot.js';

export { registerLook, type NeonLook } from './looks/slot.js';

export const neon: NeonLook = {
  layoutNeon,
  neonNodeSize,
  neonCss,
  renderNeonStructure,
  renderNeonDynamic,
  neonParts,
  neonNodeLevel,
  neonEdgeLevel,
};
