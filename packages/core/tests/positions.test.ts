import { describe, expect, it } from 'vitest';
import { parse, parseWithPositions, type FlowDiagram, type FlowPositions, type Range, type StepBlockPosition, type StepItem } from '../src/index.js';
import { neon, registerLook } from '../src/neon.js';

registerLook(neon);

const SOURCE = [
  '---',
  'title: Order flow   ',
  'look: neon',
  '---',
  'flowchart LR %% the picture',
  '  A[Client] --> B(["API; v2"]):::edge; B -.->|saves %% not| C[(Orders)]',
  '  subgraph back [Back end]',
  '    direction TB',
  '    C == writes ==> D{{Queue}} & E',
  '  end',
  '  # a line comment',
  '  classDef edge,other size:small,fill:rgb(1,2,3)',
  '  class A, back edge',
  '  style C icon:database, accent:orange',
  '  click A "https://example.com"',
  '',
  '  scenario "Happy path" loop',
  '    A -> B -> C : send %% why',
  '    together',
  '      B ->> A, C --> D & E : both',
  '    end',
  '    A is active; caption Done',
  '  end',
  '  E --> A: back',
  '',
].join('\n');

function read(source: string) {
  const { diagram, positions } = parseWithPositions(source);
  const at = (r: Range | undefined): string | undefined => r && source.slice(r.start, r.end);
  return { diagram: diagram as FlowDiagram, p: positions as FlowPositions, at };
}

function steps(body: StepBlockPosition, at: (r: Range) => string | undefined): unknown[] {
  return body.items.map((item: StepItem) => (item.kind === 'block' ? [at(item.range), steps(item.body, at), item.body.end && at(item.body.end)] : at(item.range)));
}

describe.each([
  ['LF', SOURCE],
  ['CRLF', SOURCE.replace(/\n/g, '\r\n')],
  ['CR', SOURCE.replace(/\n/g, '\r')],
  ['a byte order mark', `﻿${SOURCE}`],
])('source positions with %s', (_, source) => {
  const { diagram, p, at } = read(source);

  it('gives the settings block', () => {
    expect(at(p.settings!.range)!.split(/\r\n?|\n/)).toEqual(['---', 'title: Order flow   ', 'look: neon', '---']);
    expect(p.settings!.entries.map((e) => [at(e.range), at(e.key), at(e.value)])).toEqual([
      ['title: Order flow', 'title', 'Order flow'],
      ['look: neon', 'look', 'neon'],
    ]);
  });

  it('gives every statement, split at ";" and without comments', () => {
    expect(p.statements.map((s) => [s.kind, s.depth, at(s.range)])).toEqual([
      ['header', 0, 'flowchart LR'],
      ['nodes', 0, 'A[Client] --> B(["API; v2"]):::edge'],
      ['nodes', 0, 'B -.->|saves %% not| C[(Orders)]'.slice(0, 'B -.->|saves'.length)],
      ['group-start', 0, 'subgraph back [Back end]'],
      ['direction', 1, 'direction TB'],
      ['nodes', 1, 'C == writes ==> D{{Queue}} & E'],
      ['group-end', 0, 'end'],
      ['classDef', 0, 'classDef edge,other size:small,fill:rgb(1,2,3)'],
      ['class', 0, 'class A, back edge'],
      ['style', 0, 'style C icon:database, accent:orange'],
      ['other', 0, 'click A "https://example.com"'],
      ['scenario', 0, 'scenario "Happy path" loop'],
      ['nodes', 0, 'E --> A: back'],
    ]);
  });
});

describe('source positions', () => {
  // The `%%` inside `|saves %% not|` starts a comment: only quotes protect it.
  const source = SOURCE.replace('|saves %% not|', '|saves|');
  const { diagram, p, at } = read(source);

  it('gives every node mention', () => {
    expect(p.mentions.map((m) => [m.node, at(m.range), at(m.id), at(m.shape), at(m.label), at(m.classes)])).toEqual([
      ['A', 'A[Client]', 'A', '[Client]', 'Client', undefined],
      ['B', 'B(["API; v2"]):::edge', 'B', '(["API; v2"])', '"API; v2"', ':::edge'],
      ['B', 'B', 'B', undefined, undefined, undefined],
      ['C', 'C[(Orders)]', 'C', '[(Orders)]', 'Orders', undefined],
      ['C', 'C', 'C', undefined, undefined, undefined],
      ['D', 'D{{Queue}}', 'D', '{{Queue}}', 'Queue', undefined],
      ['E', 'E', 'E', undefined, undefined, undefined],
      ['E', 'E', 'E', undefined, undefined, undefined],
      ['A', 'A', 'A', undefined, undefined, undefined],
    ]);
  });

  it('gives every arrow, in the order of the model', () => {
    expect(p.arrows.map((a, i) => [diagram.edges[i]!.id, p.mentions[a.from]!.node, p.mentions[a.to]!.node, at(a.operator), at(a.label), a.labelForm])).toEqual([
      ['A->B', 'A', 'B', '-->', undefined, undefined],
      ['B->C', 'B', 'C', '-.->', 'saves', 'pipe'],
      ['C->D', 'C', 'D', '== writes ==>', 'writes', 'inline'],
      ['C->E', 'C', 'E', '== writes ==>', 'writes', 'inline'],
      ['E->A', 'E', 'A', '-->', 'back', 'colon'],
    ]);
  });

  it('gives group start and end', () => {
    expect(p.groups.map((g) => [at(g.start), at(g.id), at(g.label), at(g.end)])).toEqual([['subgraph back [Back end]', 'back', 'Back end', 'end']]);
    expect(p.statements[p.groups[0]!.endStatement!]!.kind).toBe('group-end');
  });

  it('gives classDef, class and style lines', () => {
    expect(
      p.looks.map((l) => [l.kind, at(l.range), l.targets.map(at), at(l.className), l.declarations.map((d) => [at(d.range), at(d.key), at(d.value)])]),
    ).toEqual([
      [
        'classDef',
        'classDef edge,other size:small,fill:rgb(1,2,3)',
        ['edge', 'other'],
        undefined,
        [
          ['size:small', 'size', 'small'],
          ['fill:rgb(1,2,3)', 'fill', 'rgb(1,2,3)'],
        ],
      ],
      ['class', 'class A, back edge', ['A', 'back'], 'edge', []],
      [
        'style',
        'style C icon:database, accent:orange',
        ['C'],
        undefined,
        [
          ['icon:database', 'icon', 'database'],
          ['accent:orange', 'accent', 'orange'],
        ],
      ],
    ]);
  });

  it('gives each scenario with its steps, blocks and end', () => {
    const [scenario] = p.scenarios;
    expect([at(scenario!.header), at(scenario!.name), p.statements[scenario!.statement]!.kind]).toEqual(['scenario "Happy path" loop', '"Happy path"', 'scenario']);
    expect(steps(scenario!.body, at)).toEqual([
      'A -> B -> C : send',
      ['together', ['B ->> A, C --> D & E : both'], 'end'],
      'A is active',
      'caption Done',
    ]);
    expect(at(scenario!.body.end)).toBe('end');
    // One line can give several steps: the chain gives two.
    expect(scenario!.body.count).toEqual([2, 1, 1, 1]);
    expect(diagram.scenarios[0]!.steps).toHaveLength(5);
  });

  it('gives the hops, arrows and label of travel lines', () => {
    const body = p.scenarios[0]!.body;
    const clauses = (item: StepItem) =>
      item.kind === 'step' ? item.clauses?.map((c) => [at(c.range), c.hops.map((h) => [at(h.range), h.ids.map(at)]), c.arrows.map(at), at(c.label)]) : undefined;
    expect(clauses(body.items[0]!)).toEqual([
      [
        'A -> B -> C : send',
        [
          ['A', ['A']],
          ['B', ['B']],
          ['C', ['C']],
        ],
        ['->', '->'],
        'send',
      ],
    ]);
    const block = body.items[1] as Extract<StepItem, { kind: 'block' }>;
    expect(clauses(block.body.items[0]!)).toEqual([
      [
        'B ->> A',
        [
          ['B', ['B']],
          ['A', ['A']],
        ],
        ['->>'],
        undefined,
      ],
      [
        'C --> D & E : both',
        [
          ['C', ['C']],
          ['D & E', ['D', 'E']],
        ],
        ['-->'],
        'both',
      ],
    ]);
    expect(clauses(body.items[2]!)).toBeUndefined();
  });

  it('covers a scenario that is not closed, state lines and a :::class without a shape', () => {
    const text = 'flowchart LR\n  a:::x --> b\n  state "Long name" as c\nscenario s\n  a -> b\n  together\n    b -> a';
    const r = read(text);
    expect(r.p.mentions.map((m) => [r.at(m.id), r.at(m.classes), r.at(m.label)])).toEqual([
      ['a', ':::x', undefined],
      ['b', undefined, undefined],
      ['c', undefined, 'Long name'],
    ]);
    expect(r.p.scenarios[0]!.body.end).toBeUndefined();
    expect(steps(r.p.scenarios[0]!.body, r.at)).toEqual(['a -> b', ['together', ['b -> a'], undefined]]);
  });

  it('is null for other diagram types', () => {
    expect(parseWithPositions('sequenceDiagram\n  A->>B: hi').positions).toBeNull();
    expect(parseWithPositions('array a\n  values 1 2').positions).toBeNull();
  });

  it('returns the same diagram and diagnostics as parse', () => {
    for (const text of [SOURCE, SOURCE.replace(/\n/g, '\r\n'), 'flowchart\n a --> \n ???\nscenario x\n  huh', '', '---\nlook: no\n', 'sequenceDiagram\n A->>B: x']) {
      const { positions: _, ...rest } = parseWithPositions(text);
      expect(rest).toEqual(parse(text));
    }
  });
});
