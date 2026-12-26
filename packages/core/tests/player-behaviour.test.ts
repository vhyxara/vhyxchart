// @vitest-environment jsdom
/** Behaviour of the player that the recorded sessions do not reach: timing, visibility, keys and following. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPlayer, type PlayerOptions } from '../src/browser.js';

const SRC = `flowchart LR
  a --> b
scenario one
  a -> b : hi
  b is done
scenario two
  a -> b
  b is error`;

let queued: FrameRequestCallback[] = [];
let now = 0;
window.requestAnimationFrame = (cb) => queued.push(cb);
window.cancelAnimationFrame = () => (queued = []);
/** One frame, `ms` after the one before. */
const frame = (ms = 50): void => {
  const due = queued;
  queued = [];
  now += ms;
  for (const cb of due) cb(now);
};

/** An IntersectionObserver that says what the test tells it to. */
let see: (visible: boolean) => void = () => {};
const watch = (): void => {
  Object.assign(window, {
    IntersectionObserver: class {
      constructor(cb: (entries: Array<{ isIntersecting: boolean }>) => void) {
        see = (isIntersecting) => cb([{ isIntersecting }]);
      }
      observe() {}
      disconnect() {}
    },
  });
};

const mount = (options: PlayerOptions = {}) => {
  queued = [];
  const host = document.createElement('div');
  document.body.append(host);
  return { host, player: createPlayer(host, SRC, { autoplay: false, ...options }) };
};

/** A stage narrower than its diagram, with the moving part off to the right. */
const narrow = (host: HTMLElement, size: (el: Element) => number = () => 40) => {
  const stage = host.querySelector<HTMLElement>('.vc-stage')!;
  Object.defineProperties(stage, { scrollWidth: { value: 900 }, clientWidth: { value: 300 } });
  const scrolled = { left: 0 };
  Object.defineProperty(stage, 'scrollLeft', { get: () => scrolled.left, set: (v: number) => (scrolled.left = v) });
  stage.scrollTo = ((o: ScrollToOptions) => (scrolled.left = o.left!)) as never;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const width = this === stage ? 300 : size(this);
    const left = this === stage ? 0 : 500;
    return { left, right: left + width, top: 0, bottom: width, width, height: width, x: left, y: 0, toJSON: () => ({}) };
  });
  return { stage, scrolled };
};

const key = (target: Element, k: string): void => void target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as { IntersectionObserver?: unknown }).IntersectionObserver;
  document.body.innerHTML = '';
});

describe('player timing and visibility', () => {
  it('does not jump ahead after a long gap between frames', () => {
    const { player } = mount();
    player.play();
    frame();
    const before = player.time;
    frame(5000);
    expect(player.time - before).toBe(100);
  });

  it('stays where it is sought to during the pause before a loop', () => {
    const { player } = mount({ loop: true, speed: 1000 });
    player.play();
    frame();
    frame();
    expect(player.time).toBe(player.timeline.duration);
    player.seek(300);
    frame(2000);
    expect(player.time).toBeGreaterThan(300);
  });

  it('waits until it is on screen to play', () => {
    watch();
    const { player } = mount();
    see(false);
    player.play();
    expect(player.playing).toBe(false);
    see(true);
    expect(player.playing).toBe(true);
  });

  it('plays the story chosen after the one before has run to its end', () => {
    const { player } = mount({ loop: false, speed: 1000 });
    player.play();
    frame();
    frame();
    expect(player.playing).toBe(false);
    player.setScenario(1);
    expect(player.playing).toBe(true);
  });
});

describe('player keys', () => {
  it('leaves the keys of the timeline slider to the slider', () => {
    const { host, player } = mount();
    key(host.querySelector('.vc-range')!, 'ArrowRight');
    expect(player.time).toBe(0);
    key(host.querySelector('.vc-player')!, 'ArrowRight');
    expect(player.time).toBeGreaterThan(0);
  });

  it('stops listening when destroyed', () => {
    const { host, player } = mount();
    const root = host.querySelector('.vc-player')!;
    player.destroy();
    key(root, 'ArrowRight');
    expect(player.time).toBe(0);
  });
});

describe('player following', () => {
  it.each(['pointerdown', 'wheel', 'touchstart'])('holds still after a %s on the stage, until Play', (type) => {
    const { host, player } = mount();
    const { stage, scrolled } = narrow(host);
    stage.dispatchEvent(new Event(type));
    player.seek(300);
    expect(scrolled.left).toBe(0);
    player.play();
    frame();
    expect(scrolled.left).toBeGreaterThan(0);
  });

  it('does not scroll towards parts that take no room', () => {
    const { host, player } = mount();
    const { scrolled } = narrow(host, () => 0);
    player.seek(300);
    expect(scrolled.left).toBe(0);
  });
});
