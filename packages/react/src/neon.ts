/**
 * The neon look for React, `@vhyxchart/react/neon`. It hands on this package's own
 * copy of the engine, so what is registered is what draws:
 *
 *   import { neon, registerLook } from '@vhyxchart/react/neon';
 *   registerLook(neon);
 *
 * Call it in a client module for `<VhyxChart>`, and in the server module for
 * `<VhyxChartStatic>`.
 */
export { neon, registerLook } from '@vhyxchart/core/neon';
