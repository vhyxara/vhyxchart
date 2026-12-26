// @vitest-environment jsdom
/**
 * The record of what the player does, step by step, and of what the parser reads, so that
 * either can be moved apart without changing unnoticed. `-u` records a deliberate change.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { autoRender, createPlayer, defineElement, parse, parseWithPositions, type Player, type PlayerOptions } from '../src/browser.js';
import { neon, registerLook } from '../src/neon.js';

registerLook(neon);

const dir = join(process.cwd(), 'tests/fixtures');
const fixture = (name: string): string => readFileSync(join(dir, `${name}.vhyx`), 'utf8');
const hash = (s: string): string => createHash('sha256').update(s).digest('hex').slice(0, 16);
/** Player and element ids count up as they are made, which is not part of what is shown. */
const steady = (html: string): string => html.replace(/vcp\d+/g, 'vcp');

/** A clock that moves only when told to. */
let queued: FrameRequestCallback[] = [];
let now = 0;
window.requestAnimationFrame = (cb) => queued.push(cb);
window.cancelAnimationFrame = () => (queued = []);
const run = (frames: number, ms = 50): void => {
  for (let i = 0; i < frames; i++) {
    const due = queued;
    queued = [];
    now += ms;
    for (const cb of due) cb(now);
  }
};

function mount(source: string, options: PlayerOptions = {}) {
  queued = [];
  const host = document.createElement('div');
  document.body.append(host);
  const player = createPlayer(host, source, options);
  const log: string[] = [];
  const events: string[] = [];
  player.on('state', (s) => events.push(`state ${s.playing} ${Math.round(s.time)} ${s.scenario}`));
  player.on('controls', (v) => events.push(`controls ${v}`));
  player.on('error', (d) => events.push(`error ${d.length}`));
  const note = (what: string): void => {
    log.push(`${what}: ${hash(steady(host.innerHTML))} playing=${player.playing} time=${Math.round(player.time)} scenario=${player.scenario} controls=${player.controlsVisible} events=${hash(events.join('|'))}`);
  };
  const click = (selector: string, index = 0): void => (host.querySelectorAll<HTMLElement>(selector)[index] as HTMLElement).click();
  const key = (k: string): void => void host.querySelector('.vc-player')!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
  return { host, player, log, note, click, key };
}

function session(source: string, options: PlayerOptions = {}): string {
  const { host, player, log, note, click, key } = mount(source, options);
  note('mounted');
  for (const [i, n] of [2, 10, 30, 100, 300].entries()) {
    run(n);
    note(`run ${i}`);
  }
  click('.vc-btn', 2);
  note('play button');
  run(5);
  note('after play button');
  click('.vc-chip', host.querySelectorAll('[role=tab]').length + 3);
  run(5);
  note('fastest speed');
  for (const k of [' ', 'ArrowRight', 'ArrowRight', 'ArrowLeft', 'k', 'l', 'j', 'c', 'c', 'Home', 'x']) {
    key(k);
    run(2);
    note(`key ${k}`);
  }
  click('.vc-btn', 0);
  run(3);
  note('restart button');
  click('.vc-btn', 1);
  note('back button');
  click('.vc-btn', 3);
  note('next button');
  const range = host.querySelector<HTMLInputElement>('.vc-range')!;
  range.value = String(Math.round(player.timeline.duration / 2));
  range.dispatchEvent(new Event('input'));
  note('scrubbed');
  click('.vc-toggle');
  note('switch');
  click('.vc-toggle');
  player.setControlsVisible(false);
  player.setControlsVisible(false);
  note('controls off');
  if (host.querySelectorAll('[role=tab]').length > 1) {
    player.play();
    click('[role=tab]', 1);
    run(8);
    note('second story');
  }
  player.toggle();
  run(4);
  note('toggled');
  player.setSpeed(-1);
  player.seek(-5);
  note('seek before the start');
  player.seek(1e9);
  note('seek past the end');
  player.play();
  run(3);
  player.setSource('flowchart LR\n  a --> b\n  nonsense here (\nscenario s\n  a -> b\n  a -> zz');
  run(3);
  note('new source with an error');
  player.setSource(source);
  note('old source again');
  log.push(`toSvg: ${hash(player.toSvg())} ${hash(player.toSvg(true))}`);
  player.destroy();
  note('destroyed');
  host.remove();
  return log.join('\n');
}

const OPTIONS: Array<[string, PlayerOptions]> = [
  ['defaults', {}],
  ['still', { autoplay: false, controls: false, loop: false, speed: 2, scenario: 1 }],
  ['bare', { header: false, controlsToggle: false, controlsPosition: 'top', layout: 'plain', showErrors: false, follow: false, loop: true }],
  ['dressed', { title: 'Mine', theme: 'light', classNames: { root: 'r', header: 'h', title: 't', stage: 's', caption: 'c', controls: 'k', button: 'b', play: 'p', progress: 'g', speed: 'v', scenarios: 'n', toggle: 'o' }, styles: { stage: 'background: red', caption: 'color: blue', root: 'margin: 1px' } }],
];

describe('the player', () => {
  afterEach(() => vi.restoreAllMocks());

  for (const file of ['flow-groups-story', 'sequence-all', 'example-bubble']) {
    for (const look of file.startsWith('flow') ? ['plain', 'neon'] : ['plain']) {
      it.each(OPTIONS)(`${file} ${look}, %s`, async (name, options) => {
        const text = look === 'neon' ? fixture(file).replace('---\n', '---\nlook: neon\n') : fixture(file);
        await expect(`${session(text, options)}\n`).toMatchFileSnapshot(`record-player/${file}-${look}-${name}.txt`);
      });
    }
  }

  it('follows what moves on a narrow screen', async () => {
    let clock = 0;
    vi.spyOn(window.performance, 'now').mockImplementation(() => clock);
    const reduced = { matches: false };
    window.matchMedia = (() => reduced) as never;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      // The stage is the window; everything else sits further right the later it comes among its siblings.
      const at = this.classList.contains('vc-stage') ? 0 : 160 + [...this.parentNode!.children].indexOf(this) * 170;
      return { left: at, right: at + 40, top: 0, bottom: 10, width: 40, height: 10, x: at, y: 0, toJSON: () => ({}) };
    });
    const { host, player, log } = mount(fixture('example-checkout'), { autoplay: false });
    const stage = host.querySelector<HTMLElement>('.vc-stage')!;
    Object.defineProperties(stage, { scrollWidth: { value: 900 }, clientWidth: { value: 300 } });
    let left = 0;
    Object.defineProperty(stage, 'scrollLeft', { get: () => left, set: (v: number) => (left = v) });
    stage.scrollTo = ((o: ScrollToOptions) => (left = o.left!)) as never;
    const at = (what: string): void => void log.push(`${what}: ${left.toFixed(2)}`);
    for (let i = 1; i <= 8; i++) {
      player.seek((player.timeline.duration * i) / 9);
      at(`seek ${i}`);
    }
    player.seek(0);
    player.play();
    left = 0; // so that the easing towards the moving part shows
    for (let i = 0; i < 12; i++) {
      run(5);
      at(`playing ${i}`);
    }
    stage.dispatchEvent(new Event('wheel'));
    run(20);
    at('just swiped');
    clock = 10_000;
    run(5);
    at('later');
    reduced.matches = true;
    player.pause();
    player.seek(player.timeline.duration / 2);
    at('reduced motion');
    player.destroy();
    delete (window as { matchMedia?: unknown }).matchMedia;
    await expect(`${log.join('\n')}\n`).toMatchFileSnapshot('record-player/follow.txt');
  });

  it('pauses off screen, and honours reduced motion', () => {
    let seen!: (entries: Array<{ isIntersecting: boolean }>) => void;
    const disconnect = vi.fn();
    Object.assign(window, { IntersectionObserver: class { constructor(cb: typeof seen) { seen = cb; } observe() {} disconnect = disconnect; } });
    const { player } = mount(fixture('example-checkout'));
    expect(player.playing).toBe(true);
    seen([{ isIntersecting: false }]);
    expect(player.playing).toBe(false);
    seen([{ isIntersecting: true }]);
    expect(player.playing).toBe(true);
    seen([{ isIntersecting: false }]);
    player.pause();
    seen([{ isIntersecting: true }]);
    expect(player.playing).toBe(false);
    player.destroy();
    expect(disconnect).toHaveBeenCalled();
    delete (window as { IntersectionObserver?: unknown }).IntersectionObserver;
    window.matchMedia = (() => ({ matches: true })) as never;
    const still = mount(fixture('example-checkout'));
    expect(still.player.playing).toBe(false);
    still.player.destroy();
    delete (window as { matchMedia?: unknown }).matchMedia;
  });

  it('mounts from code blocks and from the element', async () => {
    document.body.innerHTML = '<pre><code class="language-vhyx">flowchart LR\n a--&gt;b</code></pre><div class="vhyxchart" data-source="flowchart LR\n c--&gt;d"></div><pre><code class="language-mermaid">flowchart LR\n e--&gt;f</code></pre>';
    const players: Player[] = autoRender(document, { autoplay: false });
    expect(autoRender(document)).toHaveLength(0);
    players.push(...autoRender(document, { compatibleFences: true, autoplay: false }));
    const out = [`blocks ${players.length}: ${hash(steady(document.body.innerHTML))}`];
    players.forEach((p) => p.destroy());
    defineElement('vc-record');
    document.body.innerHTML = `<vc-record autoplay="false" controls="false" controls-toggle="false" controls-position="top" header="false" chart-title="T" layout="plain" theme="dark" scenario="1">${fixture('flow-groups-story')}</vc-record>`;
    const element = document.querySelector('vc-record') as HTMLElement & { chart: Player; code: string };
    out.push(`element: ${hash(steady(element.innerHTML))}`);
    element.setAttribute('theme', 'light');
    out.push(`changed attribute: ${hash(steady(element.innerHTML))}`);
    element.code = 'flowchart LR\n  x --> y';
    out.push(`new code: ${hash(steady(element.innerHTML))}`);
    element.remove();
    await expect(`${out.join('\n')}\n`).toMatchFileSnapshot('record-player/mounting.txt');
  });
});

/** Lines that are wrong, odd or rare, so that messages and positions are recorded too. */
const AWKWARD = [
  '',
  '%% only a comment',
  'nonsense',
  '---\ntitle: x\nbadkey\nlook: odd\nspeed: fast\ntheme: pink\n',
  'flowchart XY\n  a[unclosed --> b\n  c -->\n  --> d\n  e -- text --> f\n  g -. dotted .-> h\n  i == thick ==> j\n  k & l --> m & n\n  o:::hot --> p["quoted ] text"]\n  subgraph one\n  subgraph two [Two]\n  end\n',
  'flowchart LR\n  end\n  direction TB\n  classDef a fill:#fff,icon:nothing,size:huge,accent:teal,badge:x\n  class missing a\n  style missing fill:#000\n  linkStyle default stroke:red\n  click a "u"\n  a@{ shape: rect }\n  a-->b; b-->c;',
  'flowchart LR\n  a-->b\nscenario\n  a -> c\n  b -> a\n  c is strange\n  wait soon\n  highlight\n  note\n  caption\n  together\n    a -> b\nscenario two loop\n  end\n  a => b : x\n  a -x b\n  reset now',
  'sequenceDiagram\n  participant A as\n  A->>: x\n  ->>B: y\n  end\n  else\n  and\n  note sideways A: n\n  deactivate A\n  activate\n  loop\n  A->>B: in loop\n  unknown line\n',
  'array\n  values: 3, b, 1\n  scenario s\n    compare 0 9\n    swap 0 1\n    mark 0 done\n    pointer i 1\n    pointer i none\n    set 0 5\n    insert 1 2\n    strange',
  'stateDiagram-v2\n  direction LR\n  state "Long name" as s1\n  state s2 {\n    [*] --> s3\n  }\n  s1 --> s2 : go\n  note right of s1 : n\n',
];

describe('the parser', () => {
  it('reads every fixture and awkward input as before', async () => {
    const inputs = [...readdirSync(dir).filter((f) => f.endsWith('.vhyx')).sort().map((f) => [f, readFileSync(join(dir, f), 'utf8')]), ...AWKWARD.map((t, i) => [`awkward ${i}`, t])];
    const out = inputs.flatMap(([name, text]) =>
      [text!, text!.replace(/\n/g, '\r\n')].map((t, crlf) => {
        const parsed = parseWithPositions(t);
        expect(parsed.diagram).toEqual(parse(t).diagram);
        return `${name}${crlf ? ' crlf' : ''}: model ${hash(JSON.stringify(parsed.diagram))} messages ${parsed.diagnostics.length} ${hash(JSON.stringify(parsed.diagnostics))} positions ${hash(JSON.stringify(parsed.positions ?? null))}`;
      }),
    );
    await expect(`${out.join('\n')}\n`).toMatchFileSnapshot('record-player/parser.txt');
  });
});
