/** The player's elements, built once. What they do is given by the caller. */
import type { PlayerOptions, PlayerSlot } from './types.js';

/**
 * Player control icons: the Vhyxara media drawings (play, pause, skip-back, skip-forward from @vhyxui/icons),
 * filled with the button's text colour so they stay legible at 14px. Fixed, trusted markup.
 */
const icon = (paths: string): string =>
  `<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;

export const ICONS = {
  restart: icon('<path d="M6 5v14"/><path d="M19 6.2v11.6a1 1 0 0 1-1.55.83L9.3 12.83a1 1 0 0 1 0-1.66l8.15-5.8a1 1 0 0 1 1.55.83Z"/>'),
  back: icon('<path d="M16 5.8v12.4a1 1 0 0 1-1.52.85l-10-6.2a1 1 0 0 1 0-1.7l10-6.2A1 1 0 0 1 16 5.8Z"/>'),
  play: icon('<path d="M8 5.8v12.4a1 1 0 0 0 1.52.85l10-6.2a1 1 0 0 0 0-1.7l-10-6.2A1 1 0 0 0 8 5.8Z"/>'),
  pause: icon('<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>'),
  forward: icon('<path d="M18 5v14"/><path d="M5 6.2v11.6a1 1 0 0 0 1.55.83l8.15-5.8a1 1 0 0 0 0-1.66L6.55 5.37A1 1 0 0 0 5 6.2Z"/>'),
};

/** What the buttons, the timeline and the speed choices ask for. */
export interface Actions {
  toggleControls(): void;
  restart(): void;
  step(delta: 1 | -1): void;
  toggle(): void;
  scrub(ms: number): void;
  speed(multiplier: number): void;
}

export const SPEEDS = [0.5, 1, 1.5, 2];

export function createDom(container: HTMLElement, options: PlayerOptions, on: Actions) {
  const doc = container.ownerDocument;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, slot?: PlayerSlot): HTMLElementTagNameMap[K] => {
    const node = doc.createElement(tag);
    node.className = slot && options.classNames?.[slot] ? `${cls} ${options.classNames[slot]}` : cls;
    const css = slot ? options.styles?.[slot] : undefined;
    if (css) node.style.cssText = node.style.cssText ? `${node.style.cssText};${css}` : css;
    return node;
  };

  const root = el('div', 'vc-player', 'root');
  root.tabIndex = 0;
  root.dataset['layout'] = options.layout ?? 'card';
  root.dataset['controlsPosition'] = options.controlsPosition ?? 'bottom';

  // Header: title + step counter | scenario tabs + Controls switch
  const header = el('div', 'vc-header', 'header');
  const heading = el('div', 'vc-heading');
  const titleEl = el('span', 'vc-title', 'title');
  const stepEl = el('span', 'vc-step');
  heading.append(titleEl, stepEl);
  const headerActions = el('div', 'vc-header-actions');
  const scenarioTabs = el('div', 'vc-scenarios', 'scenarios');
  scenarioTabs.setAttribute('role', 'tablist');
  scenarioTabs.setAttribute('aria-label', 'Scenario');
  const toggleBtn = el('button', 'vc-toggle', 'toggle');
  toggleBtn.type = 'button';
  toggleBtn.setAttribute('role', 'switch');
  toggleBtn.innerHTML = '<span>Controls</span><span class="vc-toggle-track" aria-hidden="true"><span class="vc-toggle-thumb"></span></span>';
  toggleBtn.addEventListener('click', () => on.toggleControls());
  headerActions.append(scenarioTabs, toggleBtn);
  header.append(heading, headerActions);

  const stage = el('div', 'vc-stage', 'stage');
  const caption = el('div', 'vc-caption', 'caption');
  caption.setAttribute('aria-live', 'polite');

  // Controller: collapsible (grid 1fr ↔ 0fr) so it opens and closes smoothly
  const controlsEl = el('div', 'vc-controls', 'controls');
  const controlsInner = el('div', 'vc-controls-inner');
  const bar = el('div', 'vc-bar');
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Diagram playback');
  controlsInner.append(bar);
  controlsEl.append(controlsInner);

  const errors = el('div', 'vc-errors');
  errors.setAttribute('role', 'alert');
  root.append(header, stage, caption, controlsEl, errors);
  container.replaceChildren(root);

  const button = (icon: string, title: string, onClick: () => void, slot: PlayerSlot = 'button'): HTMLButtonElement => {
    const b = el('button', 'vc-btn', slot);
    b.type = 'button';
    b.innerHTML = icon;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.addEventListener('click', onClick);
    return b;
  };
  const transport = el('div', 'vc-transport');
  const restartBtn = button(ICONS.restart, 'Restart', () => on.restart());
  const backBtn = button(ICONS.back, 'Previous step', () => on.step(-1));
  const playBtn = button(ICONS.play, 'Play', () => on.toggle(), 'play');
  playBtn.dataset['primary'] = '';
  const fwdBtn = button(ICONS.forward, 'Next step', () => on.step(1));
  transport.append(restartBtn, backBtn, playBtn, fwdBtn);

  // Timeline: a drawn track (fill, step ticks, thumb) under a transparent native range for input and a11y
  const timelineEl = el('div', 'vc-timeline');
  const progress = el('div', 'vc-progress', 'progress');
  const track = el('div', 'vc-progress-track');
  const fill = el('div', 'vc-progress-fill');
  const ticks = el('div', '');
  const thumb = el('div', 'vc-progress-thumb');
  track.append(fill, ticks, thumb);
  const range = el('input', 'vc-range');
  range.type = 'range';
  range.min = '0';
  range.step = '1';
  range.setAttribute('aria-label', 'Timeline');
  range.addEventListener('input', () => {
    on.scrub(Number(range.value));
  });
  progress.append(track, range);
  const timeLabel = el('span', 'vc-time');
  timelineEl.append(progress, timeLabel);

  const speedGroup = el('div', 'vc-speed', 'speed');
  speedGroup.setAttribute('role', 'radiogroup');
  speedGroup.setAttribute('aria-label', 'Speed');
  const speedButtons = SPEEDS.map((v) => {
    const b = el('button', 'vc-chip');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.textContent = `${v}×`;
    b.addEventListener('click', () => on.speed(v));
    return b;
  });
  speedGroup.append(...speedButtons);
  bar.append(transport, timelineEl, speedGroup);

  return { el, root, header, titleEl, stepEl, scenarioTabs, toggleBtn, stage, caption, controlsEl, errors, playBtn, range, ticks, timeLabel, speedButtons };
}
