import { autoRender, defineElement } from './browser.js';
import { neon, registerLook } from './neon.js';

export * from './browser.js';

// Before any element is defined, or tags already on the page would draw plain.
registerLook(neon);
defineElement();

// <script src="vhyxchart.global.js" data-auto></script> renders fences on load.
const current = typeof document !== 'undefined' ? (document.currentScript as HTMLScriptElement | null) : null;
if (current?.hasAttribute('data-auto')) {
  const run = (): void => void autoRender(document, { compatibleFences: current.getAttribute('data-compatible-fences') !== null });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
}
