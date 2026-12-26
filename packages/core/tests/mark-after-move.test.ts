// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createPlayer } from '../src/browser.js';
import { compileTimeline, frameAt, layout, parse, renderAnimatedSvg, renderSvg } from '../src/index.js';
import { neonNodeLevel } from '../src/looks/neon/render.js';
import { neon, registerLook } from '../src/neon.js';

registerLook(neon);

const diagram = (story: string, look = 'neon') => parse(`---\nlook: ${look}\n---\nflowchart LR\n  a[One] --> b[Two]\n  a --> c[Three]\n  scenario s\n${story}`).diagram;
const timeline = (story: string, look?: string) => compileTimeline(diagram(story, look), 0);
/** The glow a move or a highlight puts on a box, at `t`. */
const glow = (story: string, t: number, box = 'b') => frameAt(timeline(story), t).pulses[box] ?? 0;
const MARKS = ['is done', 'is error', 'is warn', 'is skipped', 'is idle'];

describe('a mark that follows a move', () => {
  const travel = timeline('    a -> b').duration;

  it.each(MARKS)('"%s": the glow of the arrival fades as the mark rises, and is gone when it stands', (mark) => {
    const story = `    a -> b\n    b ${mark}`;
    const end = timeline(story).duration;
    expect(end).toBeCloseTo(travel + 380);
    // Half way up the mark, half of the arrival glow is left.
    expect(glow(story, travel + 190)).toBeCloseTo(Math.sin((190 / 520) * Math.PI) / 2);
    expect(glow(story, end)).toBe(0);
    expect(glow(story, end + 100)).toBe(0);
    // Stepping back: the end of the move is as it was.
    expect(glow(story, travel)).toBe(0);
  });

  it('shows at the end of the story, neon and plain', () => {
    const story = '    a -> b\n    b is done';
    const level = neonNodeLevel(frameAt(timeline(story), timeline(story).duration), 'b').glow;
    expect(level.accent).toBe(0);
    expect(level.done).toBe(1);
    const plain = diagram(story, 'classic');
    const tl = compileTimeline(plain, 0);
    const drawn = (t: number) => renderSvg(plain, layout(plain), { frame: frameAt(tl, t) });
    // A plain box grows with that glow: while the mark rises it still does, at the end it does not.
    expect(drawn(tl.steps[1]!.start + 100)).toContain(' scale(');
    expect(drawn(tl.duration)).not.toContain(' scale(');
  });

  it('working keeps the arrival glow, which is its own light', () => {
    const story = '    a -> b\n    b is active';
    expect(glow(story, timeline(story).duration)).toBeCloseTo(Math.sin((380 / 520) * Math.PI));
  });

  it('a highlight asked for after the mark still shows', () => {
    const story = '    a -> b\n    b is done\n    highlight b';
    const start = timeline(story).steps[2]!.start;
    expect(glow(story, start + 260)).toBeCloseTo(1);
  });

  it('a move that arrives after the mark still glows, also inside one Together', () => {
    const later = '    b is done\n    a -> b';
    const t = timeline(later);
    expect(glow(later, t.duration + 260)).toBeCloseTo(1);
    const together = '    together\n      a -> b\n      b is done\n    end';
    const arrival = timeline(together).actions.find((x) => x.action.kind === 'pulse')!;
    expect(glow(together, arrival.start + 260)).toBeCloseTo(1);
  });

  it('only the marked box', () => {
    const story = '    together\n      a -> b\n      a -> c\n    end\n    b is done';
    const end = timeline(story).duration;
    expect(glow(story, end, 'b')).toBe(0);
    expect(glow(story, end, 'c')).toBeGreaterThan(0.7);
  });

  it('the player and the animated file say the same', () => {
    const story = '    a -> b\n    b is error';
    const source = `---\nlook: neon\n---\nflowchart LR\n  a[One] --> b[Two]\n  scenario s\n${story}`;
    const host = document.body.appendChild(document.createElement('div'));
    const player = createPlayer(host, source, { autoplay: false });
    player.seek(player.timeline.duration);
    const level = () => host.querySelector('[data-vc-node="b"] [data-vc-glow="accent"]')!.getAttribute('opacity');
    expect(level()).toBe('0.000');
    player.seek(player.timeline.steps[0]!.end);
    player.seek(player.timeline.duration);
    expect(level()).toBe('0.000');
    player.destroy();
    const animated = renderAnimatedSvg(parse(source).diagram, { scenario: 0 });
    const accent = /data-vc-node="b"[\s\S]*?data-vc-glow="accent"[^>]*>[\s\S]*?<animate [^>]*values="([^"]*)"/.exec(animated)![1]!.split(';');
    expect(accent.at(-1)).toBe('0');
  });
});
