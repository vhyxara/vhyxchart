/** Keeps what is moving in view when the diagram is wider than the stage. */

export function createFollow(win: Window | null, stage: HTMLElement, enabled: boolean) {
  // Follow: when the diagram is wider than the stage (phones), keep what is moving in view. The first
  // non-empty group wins: travelling tokens, then compared cells and pointers, then active parts.
  const FOCUS = [
    '.vc-token',
    '[data-vc-cell][data-compare], .vc-pointer',
    '[data-vc-edge][data-active], [data-vc-node][data-state="active"], [data-vc-msg][data-state="sending"], [data-vc-cell][data-state="active"]',
  ];
  let readerScrollUntil = 0;
  const readerScrolled = (): void => { readerScrollUntil = (win?.performance.now() ?? 0) + 2500; };
  for (const type of ['pointerdown', 'wheel', 'touchstart'] as const) stage.addEventListener(type, readerScrolled, { passive: true });
  const follow = (svg: SVGSVGElement | null, easing: boolean): void => {
    if (!enabled || !svg || !win) return;
    const max = stage.scrollWidth - stage.clientWidth;
    if (max <= 1 || win.performance.now() < readerScrollUntil) return;
    let els: Element[] = [];
    for (const sel of FOCUS) {
      els = Array.from(svg.querySelectorAll(sel));
      if (els.length) break;
    }
    if (!els.length) return;
    const box = stage.getBoundingClientRect();
    let lo = Infinity;
    let hi = -Infinity;
    for (const e of els) {
      const r = e.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      lo = Math.min(lo, r.left - box.left + stage.scrollLeft);
      hi = Math.max(hi, r.right - box.left + stage.scrollLeft);
    }
    if (!Number.isFinite(lo)) return;
    const target = Math.max(0, Math.min(max, (lo + hi) / 2 - stage.clientWidth / 2));
    const reduce = win.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) stage.scrollLeft = target;
    else if (easing) stage.scrollLeft += (target - stage.scrollLeft) * 0.12;
    else stage.scrollTo({ left: target, behavior: 'smooth' });
  };

  return {
    follow,
    /** Playing again: forget that the reader just swiped. */
    reset: (): void => {
      readerScrollUntil = 0;
    },
  };
}
