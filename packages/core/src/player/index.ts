import type { Diagnostic } from '../errors.js';
import type { Diagram } from '../model.js';
import { parse } from '../parser/index.js';
import { layout as computeLayout } from '../layout/index.js';
import type { Layout } from '../layout/types.js';
import { compileTimeline, frameAt, type Timeline } from '../timeline/index.js';
import { hashId, renderSvg } from '../render/svg.js';
import { renderAnimatedSvg } from '../render/animate.js';
import { isNeon, missingLook, slot } from '../looks/slot.js';
import { injectCss } from './styles.js';
import type { PlayerOptions, PlayerEvents, Player } from './types.js';
export { type PlayerSlot, type PlayerOptions, type PlayerEvents, type Player } from './types.js';
import { createDom, ICONS, SPEEDS } from './dom.js';
import { readDrawing, type Drawing } from './drawing.js';
import { createFollow } from './follow.js';

function fmt(ms: number): string {
  const s = Math.max(0, ms) / 1000;
  return `${s.toFixed(1)}s`;
}

let instances = 0;

/**
 * Mounts an interactive, animated diagram into `container`.
 *
 * @example
 * const player = createPlayer(document.getElementById('diagram')!, source, { theme: 'dark' });
 * player.on('state', (s) => console.log(s.playing));
 */
export function createPlayer(container: HTMLElement, source: string, options: PlayerOptions = {}): Player {
  const doc = container.ownerDocument;
  const win = doc.defaultView;
  injectCss(doc);
  const uid = `vcp${++instances}`;
  const listeners: { [K in keyof PlayerEvents]: Set<PlayerEvents[K]> } = { frame: new Set(), state: new Set(), error: new Set(), controls: new Set() };
  const reducedMotion = !!win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  let diagram!: Diagram;
  let lay!: Layout;
  let diagnostics: Diagnostic[] = [];
  let timeline!: Timeline;
  let scenario = options.scenario ?? 0;
  let time = 0;
  let playing = false;
  let speed = options.speed ?? 1;
  let raf = 0;
  let last = 0;
  let holdUntil = 0;
  let visible = true;
  let wantPlay = false;
  let svg: SVGSVGElement | null = null;
  let drawing: Drawing | null = null;

  const dom = createDom(container, options, {
    toggleControls: () => api.setControlsVisible(!controlsVisible),
    restart: () => api.restart(),
    step: (delta) => api.step(delta),
    toggle: () => api.toggle(),
    scrub: (ms) => {
      api.pause();
      api.seek(ms);
    },
    speed: (multiplier) => api.setSpeed(multiplier),
  });
  const { el, root, header, titleEl, stepEl, scenarioTabs, toggleBtn, stage, caption, controlsEl, errors, playBtn, range, ticks, timeLabel, speedButtons } = dom;

  let controlsVisible = true;
  let controlsAvailable = false;
  const renderControls = (): void => {
    const open = controlsAvailable && controlsVisible;
    controlsEl.dataset['open'] = String(open);
    controlsEl.style.display = controlsAvailable ? '' : 'none';
    if (open) controlsEl.removeAttribute('inert');
    else controlsEl.setAttribute('inert', '');
    toggleBtn.setAttribute('aria-checked', String(open));
    toggleBtn.setAttribute('aria-label', open ? 'Hide playback controls' : 'Show playback controls');
  };
  const renderSpeed = (): void => {
    speedButtons.forEach((b, i) => b.setAttribute('aria-checked', String(SPEEDS[i] === speed)));
  };
  const renderScenarioTabs = (): void => {
    scenarioTabs.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-selected', String(i === scenario)));
  };
  const renderTicks = (): void => {
    const total = timeline.duration || 1;
    ticks.replaceChildren(
      ...timeline.steps.slice(0, -1).map((step) => {
        const t = el('span', 'vc-progress-tick');
        t.style.left = `${(step.end / total) * 100}%`;
        t.dataset['end'] = String(step.end);
        return t;
      }),
    );
  };

  const emit = <K extends keyof PlayerEvents>(event: K, payload: Parameters<PlayerEvents[K]>[0]): void => {
    for (const l of listeners[event]) (l as (p: typeof payload) => void)(payload);
  };
  const emitState = (): void => emit('state', { playing, time, duration: timeline.duration, scenario });

  const build = (src: string): void => {
    const parsed = parse(src);
    diagram = parsed.diagram;
    const missing = missingLook(parsed.diagram);
    diagnostics = missing ? [...parsed.diagnostics, missing] : parsed.diagnostics;
    if (scenario >= Math.max(1, diagram.scenarios.length)) scenario = 0;
    timeline = compileTimeline(diagram, scenario);
    const hasTimeline = timeline.duration > 0;
    // `look: neon` is always dark, and so are the controls around it.
    const theme = isNeon(diagram) ? 'dark' : (options.theme ?? diagram.config.theme);
    root.dataset['vcTheme'] = theme;
    root.toggleAttribute('data-vc-neon', isNeon(diagram));

    // Header: shown when enabled and it has something to show. When it carries the title, the stage is drawn
    // without the diagram's own title (no duplicate, no reserved space). Exports keep the title.
    const title = options.title ?? diagram.config.title;
    const multiScenario = diagram.kind !== 'sequence' && diagram.scenarios.length > 1;
    const showToggle = hasTimeline && options.controlsToggle !== false;
    const showHeader = options.header !== false && Boolean(title || hasTimeline || multiScenario || showToggle);
    header.style.display = showHeader ? '' : 'none';
    titleEl.textContent = title ?? '';
    titleEl.style.display = title ? '' : 'none';
    stepEl.style.display = hasTimeline ? '' : 'none';
    toggleBtn.style.display = showToggle ? '' : 'none';
    const titleInHeader = showHeader && Boolean(title);
    const { title: _omit, ...configWithoutTitle } = diagram.config;
    const drawn: Diagram = titleInHeader ? { ...diagram, config: configWithoutTitle } : diagram;

    lay = computeLayout(drawn);
    const initial = hasTimeline ? frameAt(timeline, 0) : undefined;
    stage.innerHTML = renderSvg(drawn, lay, { id: `${uid}${hashId(src)}`, theme, background: false, ...(initial ? { frame: initial } : {}) });
    svg = stage.querySelector('svg');
    // Neon drawings use units about twice as fine, so their natural size on screen is half.
    const scale = lay.kind === 'flow' && lay.look === 'neon' ? 0.5 : 1;
    svg?.style.setProperty('--vc-natural-width', `${lay.width * scale}px`);
    if (titleInHeader && title) svg?.setAttribute('aria-label', title);
    drawing = svg ? readDrawing(svg) : null;
    // The neon canvas is black; the space around it in the stage matches.
    const canvas = lay.kind === 'flow' && lay.look === 'neon' ? '#020204' : '';
    for (const [part, slot] of [[stage, 'stage'], [caption, 'caption']] as const) {
      if (!options.styles?.[slot]?.includes('background')) part.style.backgroundColor = canvas;
    }
    controlsAvailable = hasTimeline;
    renderControls();
    caption.style.display = hasTimeline ? '' : 'none';
    scenarioTabs.replaceChildren(
      ...diagram.scenarios.map((sc, i) => {
        const b = el('button', 'vc-chip');
        b.type = 'button';
        b.setAttribute('role', 'tab');
        b.textContent = sc.name;
        b.addEventListener('click', () => api.setScenario(i));
        return b;
      }),
    );
    scenarioTabs.style.display = multiScenario ? '' : 'none';
    renderScenarioTabs();
    renderSpeed();
    range.max = String(Math.max(1, Math.round(timeline.duration)));
    renderTicks();

    const errs = diagnostics.filter((d) => d.severity === 'error');
    errors.style.display = options.showErrors !== false && errs.length > 0 ? '' : 'none';
    errors.textContent = errs.map((d) => `Line ${d.line}: ${d.message}${d.suggestion ? `\n  → ${d.suggestion}` : ''}`).join('\n');
    if (errs.length > 0) emit('error', errs);
    root.setAttribute('aria-label', title ?? `${diagram.kind} diagram`);
  };

  const follower = createFollow(win, stage, options.follow !== false);

  const apply = (): void => {
    if (!svg || timeline.duration <= 0) return;
    const frame = frameAt(timeline, time);
    drawing?.show(diagram, lay, frame);
    const stepLabel = timeline.steps[frame.stepIndex]?.label;
    caption.textContent = frame.caption ?? (frame.stepIndex >= 0 && stepLabel ? stepLabel : '');
    stepEl.textContent = `${Math.max(0, frame.stepIndex + 1)} / ${timeline.steps.length}`;
    range.value = String(Math.round(time));
    range.setAttribute('aria-valuetext', `${fmt(time)} of ${fmt(timeline.duration)}`);
    root.style.setProperty('--vc-progress', `${((time / (timeline.duration || 1)) * 100).toFixed(2)}%`);
    ticks.querySelectorAll<HTMLElement>('.vc-progress-tick').forEach((t) => {
      if (Number(t.dataset['end']) <= time + 1) t.setAttribute('data-done', '');
      else t.removeAttribute('data-done');
    });
    timeLabel.textContent = `${fmt(time)} / ${fmt(timeline.duration)}`;
    follower.follow(svg, playing);
    emit('frame', frame);
  };

  const showPlayButton = (): void => {
    playBtn.innerHTML = ICONS.play;
    playBtn.title = 'Play';
    playBtn.setAttribute('aria-label', 'Play');
  };

  const tick = (now: number): void => {
    raf = 0;
    if (!playing) return;
    const dt = last ? Math.min(100, now - last) : 16;
    last = now;
    if (holdUntil) {
      if (now >= holdUntil) {
        holdUntil = 0;
        time = 0;
      }
    } else {
      time += dt * speed;
      if (time >= timeline.duration) {
        time = timeline.duration;
        if (options.loop ?? diagram.config.loop) {
          holdUntil = now + 1400;
        } else {
          playing = false;
          showPlayButton();
          emitState();
        }
      }
    }
    apply();
    if (playing) raf = win?.requestAnimationFrame(tick) ?? 0;
  };

  const start = (): void => {
    if (playing || timeline.duration <= 0 || !win) return;
    if (time >= timeline.duration) time = 0;
    playing = true;
    last = 0;
    follower.reset();
    playBtn.innerHTML = ICONS.pause;
    playBtn.title = 'Pause';
    playBtn.setAttribute('aria-label', 'Pause');
    raf = win.requestAnimationFrame(tick);
    emitState();
  };
  const stop = (): void => {
    if (!playing) return;
    playing = false;
    holdUntil = 0;
    if (raf && win) win.cancelAnimationFrame(raf);
    raf = 0;
    showPlayButton();
    emitState();
  };

  const api: Player = {
    get diagram() {
      return diagram;
    },
    get layout() {
      return lay;
    },
    get diagnostics() {
      return diagnostics;
    },
    get timeline() {
      return timeline;
    },
    get scenarios() {
      return diagram.scenarios.map((s) => s.name);
    },
    get playing() {
      return playing;
    },
    get time() {
      return time;
    },
    get scenario() {
      return scenario;
    },
    play() {
      wantPlay = true;
      if (visible) start();
    },
    pause() {
      wantPlay = false;
      stop();
    },
    toggle() {
      if (playing) api.pause();
      else api.play();
    },
    seek(ms) {
      time = Math.max(0, Math.min(timeline.duration, ms));
      holdUntil = 0;
      apply();
      emitState();
    },
    step(delta) {
      api.pause();
      const steps = timeline.steps;
      if (steps.length === 0) return;
      const eps = 1;
      if (delta > 0) {
        const next = steps.find((s) => s.end > time + eps);
        api.seek(next ? next.end : timeline.duration);
      } else {
        const prev = [...steps].reverse().find((s) => s.end < time - eps);
        api.seek(prev ? prev.end : 0);
      }
    },
    restart() {
      api.seek(0);
      api.play();
    },
    setScenario(index) {
      const was = playing;
      stop();
      scenario = index;
      timeline = compileTimeline(diagram, scenario);
      range.max = String(Math.max(1, Math.round(timeline.duration)));
      renderTicks();
      renderScenarioTabs();
      time = 0;
      apply();
      if (was || wantPlay) start();
      emitState();
    },
    setSpeed(multiplier) {
      speed = multiplier > 0 ? multiplier : 1;
      renderSpeed();
    },
    get controlsVisible() {
      return controlsAvailable && controlsVisible;
    },
    setControlsVisible(next) {
      if (next === controlsVisible) return;
      controlsVisible = next;
      renderControls();
      emit('controls', next);
    },
    setSource(src) {
      const was = playing;
      stop();
      const keepTime = time;
      build(src);
      time = Math.min(keepTime, timeline.duration);
      apply();
      if (was) start();
    },
    toSvg(animated = false) {
      if (animated) return renderAnimatedSvg(diagram, { scenario, ...(options.theme ? { theme: options.theme } : {}) });
      return renderSvg(diagram, lay, { ...(timeline.duration > 0 ? { frame: frameAt(timeline, time) } : {}), ...(options.theme ? { theme: options.theme } : {}) });
    },
    on(event, listener) {
      listeners[event].add(listener as never);
      return () => listeners[event].delete(listener as never);
    },
    destroy() {
      stop();
      observer?.disconnect();
      root.removeEventListener('keydown', onKey);
      container.replaceChildren();
    },
  };

  const onKey = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement) return;
    if (e.key === ' ' || e.key === 'k') {
      e.preventDefault();
      api.toggle();
    } else if (e.key === 'ArrowRight' || e.key === 'l') {
      e.preventDefault();
      api.step(1);
    } else if (e.key === 'ArrowLeft' || e.key === 'j') {
      e.preventDefault();
      api.step(-1);
    } else if (e.key === 'c' && options.controlsToggle !== false && controlsAvailable) {
      e.preventDefault();
      api.setControlsVisible(!controlsVisible);
    } else if (e.key === 'Home' || e.key === '0') {
      e.preventDefault();
      api.seek(0);
    }
  };
  root.addEventListener('keydown', onKey);

  build(source);
  controlsVisible = options.controls ?? diagram.config.controls;
  renderControls();
  apply();

  const IO = win && 'IntersectionObserver' in win ? (win as unknown as { IntersectionObserver: typeof IntersectionObserver }).IntersectionObserver : undefined;
  const observer =
    options.pauseOffscreen !== false && IO
      ? new IO((entries) => {
          visible = entries.some((e) => e.isIntersecting);
          if (visible && wantPlay) start();
          if (!visible) stop();
        })
      : null;
  observer?.observe(root);

  const autoplay = options.autoplay ?? (diagram.config.autoplay && !reducedMotion);
  if (autoplay) api.play();
  return api;
}
