/** What a person reads while a story plays: the names on the diagram, never the ids behind them. */
import { describe, expect, it } from 'vitest';
import { parse, compileTimeline, frameAt, layout, renderSvg, renderAnimatedSvg } from '../src/index.js';
import { neon, registerLook } from '../src/neon.js';

registerLook(neon);

const captions = (source: string, story = 0): string[] => compileTimeline(parse(source).diagram, story).steps.map((s) => s.label);

const FLOW = `---
look: neon
---
flowchart LR
  q7[Web app] --> q8["Auth<br/>service"]
  q8 --> q9[User store]
  subgraph q10 [Back office]
    q9
  end
  q8 --> plain
  scenario Sign in
    q7 -> q8 : log in
    q8 is active
    q7, q9 are done
    highlight q9
    q10 is active
    together
      q8 -> q9
      q8 -> plain
    end
    note q8 : checking the q8 way
    caption Written words stay: q7 -> q8`;

describe('playback captions', () => {
  it('use the names on boxes and groups, on one line', () => {
    expect(captions(FLOW)).toEqual([
      'Web app → Auth service: log in',
      'Auth service is working',
      'Web app, User store are done',
      'User store lights up',
      'Back office is working',
      // A box written without a name is known by what it is called.
      'Auth service → User store · Auth service → plain',
      // Text the author wrote is shown as written.
      'checking the q8 way',
      'Written words stay: q7 -> q8',
    ]);
  });

  it('read alike for two boxes with one name, and keep a long name whole', () => {
    const long = 'A very long box name that goes on to say exactly what this part of the system does for people';
    expect(captions(`flowchart LR\n  a[Worker] --> b[Worker]\n  b --> c[${long}]\n  scenario s\n    a -> b\n    c is done`)).toEqual(['Worker → Worker', `${long} is done`]);
  });

  it('use participant names in sequence diagrams', () => {
    expect(captions('sequenceDiagram\n  participant w1 as Web app\n  actor s1 as Shopper\n  s1->>w1: open\n  w1-->>s1: page')).toEqual(['Shopper → Web app: open', 'Web app → Shopper: page']);
  });

  it('use state names in state diagrams', () => {
    expect(captions('stateDiagram-v2\n  state "Waiting for payment" as w1\n  w1 --> w2\n  scenario s\n    w1 is active\n    w1 -> w2')).toEqual(['Waiting for payment is working', 'Waiting for payment → w2']);
  });

  it('put no id in any drawing of the story, and leave the diagram as written', () => {
    const { diagram } = parse(FLOW);
    const before = JSON.stringify(diagram);
    const l = layout(diagram);
    const timeline = compileTimeline(diagram, 0);
    const drawings = [renderSvg(diagram, l), renderAnimatedSvg(diagram), ...timeline.steps.flatMap((s) => [(s.start + s.end) / 2, s.end]).map((at) => renderSvg(diagram, l, { frame: frameAt(timeline, at) }))];
    // The words a drawing shows, without the two the author wrote with ids in them.
    const words = drawings.flatMap((svg) => [...svg.replace(/<style>.*?<\/style>/gs, '').matchAll(/>([^<>]+)</g)].map((m) => m[1]!)).filter((t) => !t.includes('the q8 way') && !t.includes('stay: q7'));
    expect(words.filter((t) => /\bq(7|8|9|10)\b/.test(t))).toEqual([]);
    expect(JSON.stringify(diagram)).toBe(before);
  });

  it('say every kind of step without words of its own as the studio does', () => {
    expect(captions('flowchart\n  a[A] --> b[B]\n  scenario s\n    a is error\n    a, b are warn\n    b is skipped\n    a is idle\n    a, b are idle\n    highlight a\n    highlight a, b\n    wait 800ms\n    wait 1s\n    reset')).toEqual([
      'A failed', 'A, B are warning', 'B is skipped', 'A is back to normal', 'A, B are back to normal', 'A lights up', 'A, B light up', 'Wait 0.8 s', 'Wait 1.0 s', 'Everything back to normal',
    ]);
  });

  it('say arrow, box and story in the reading messages', () => {
    const said = parse('flowchart LR\n  a --> b\n  b --> c\n  class z danger\n  style y fill:#fff\n  a ?? b\n  scenario s\n    a -> c\n    q is done\n    note r : hi\n    q -> a\n    dance').diagnostics.map((d) => `${d.code} ${d.line} ${d.message} ${d.suggestion ?? ''}`.trim());
    expect(said.join('\n')).not.toMatch(/\b(edge|node|token|scenario)s?\b(?! happy)/i);
    expect(said.join('\n')).toContain('No arrow between "a" and "c" Moves go along arrows. Add: a --> c');
    expect(said.join('\n')).toContain('class: unknown box "z"');
  });
});
