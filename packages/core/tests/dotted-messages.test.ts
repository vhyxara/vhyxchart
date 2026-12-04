// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createPlayer } from '../src/browser.js';
import { compileTimeline, frameAt, layout, parse, renderAnimatedSvg, renderSvg } from '../src/index.js';

const SOURCE = `sequenceDiagram
  A->>B: solid call
  B-->>A: dotted reply
  A--xB: dotted lost
  B--)A: dotted async
  A-->B: dotted plain
  A-->>A: dotted to itself`;
const diagram = parse(SOURCE).diagram;
const timeline = compileTimeline(diagram, 0);
const drawn = layout(diagram);

/** Each message's own paths, in the order drawn: the line, and in the animated file its grey copy. */
const paths = (svg: string): string[][] => [...svg.matchAll(/<g class="vc-msg" [^>]*>.*?(?=<g class="vc-msg" |<g class="vc-seq-notes">)/gs)].map((g) => g[0].match(/<path class="vc-msg-path[^>]*>/g)!);

/** A line of 5 and 4 ends on a whole dash: at `length`, the pattern stands at 5. */
const endsOnADash = (path: string, length: number): void => {
  const offset = Number(/ stroke-dashoffset="(-?[\d.]+)"/.exec(path)![1]);
  expect((((length + offset) % 9) + 9) % 9).toBeCloseTo(5, 1);
};
const lengths = drawn.kind === 'sequence' ? drawn.messages.map((m) => (m.self ? 97.97 : Math.abs(m.x2 - m.x1) - 2)) : [];

function checkDotted(lines: string[][]): void {
  expect(lines).toHaveLength(6);
  expect(lines[0]![0]).toContain(' pathLength="1"');
  for (let i = 1; i < 6; i++) {
    for (const path of lines[i]!) {
      expect(path).not.toContain('pathLength');
      expect(path).not.toContain('stroke-dasharray');
      endsOnADash(path, lengths[i]!);
    }
  }
}

describe('a dotted message of a sequence diagram', () => {
  it('is measured in its own length in a still drawing, and ends on a dash', () => {
    checkDotted(paths(renderSvg(diagram, drawn, { id: 'x' })));
  });

  it('is the same at every moment of a story, to come, current and earlier', () => {
    const still = paths(renderSvg(diagram, drawn, { id: 'x', frame: frameAt(timeline, 0) }));
    for (let t = 0; t <= timeline.duration; t += 97) {
      const lines = paths(renderSvg(diagram, drawn, { id: 'x', frame: frameAt(timeline, t) }));
      checkDotted(lines);
      lines.slice(1).forEach((p, i) => expect(p[0]!.replace(/ marker-end="[^"]*"/, '')).toBe(still[i + 1]![0]!.replace(/ marker-end="[^"]*"/, '')));
    }
  });

  it('is dotted in the animated drawing, its grey copy too, and is not drawn in', () => {
    const svg = renderAnimatedSvg(diagram, { id: 'x' });
    const lines = paths(svg);
    checkDotted(lines);
    expect(lines.slice(1, 5).map((p) => p.length)).toEqual([2, 2, 2, 2]);
    expect(svg.match(/attributeName="stroke-dashoffset"/g)).toHaveLength(1);
  });

  it('keeps its dashes in the player, forward and back, while a solid one still draws in', () => {
    const host = document.body.appendChild(document.createElement('div'));
    const player = createPlayer(host, SOURCE, { controls: false });
    const own = (): (string | null)[][] => [...host.querySelectorAll('.vc-msg-path:not(.vc-past)')].map((p) => ['pathLength', 'stroke-dasharray', 'stroke-dashoffset'].map((a) => p.getAttribute(a)));
    const before = own();
    expect(before.slice(1).every(([length, array, offset]) => length === null && array === null && offset !== null)).toBe(true);
    const times = timeline.steps.flatMap((s) => [s.start + 1, (s.start + s.end) / 2, s.end]);
    for (const t of [...times, ...times.slice().reverse(), 0]) {
      player.seek(t);
      const now = own();
      expect(now.slice(1)).toEqual(before.slice(1));
      expect(now[0]![0]).toBe('1');
    }
    player.seek(timeline.steps[0]!.start + 100);
    expect(own()[0]!.slice(1)).toEqual(['1', expect.stringMatching(/^0\.\d+$/)]);
    player.destroy();
  });
});
