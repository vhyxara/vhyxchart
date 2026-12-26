/**
 * `look: neon` line ends: behind every head there is a straight piece long enough
 * for the gap and the head, so no bend sits under a head. Checked from the
 * finished routes, on small files and on generated ones.
 */
import { describe, expect, it } from 'vitest';
import { parse, layout } from '../src/index.js';
import type { FlowLayout, Route } from '../src/index.js';
import { neon as neonLook, registerLook } from '../src/neon.js';

registerLook(neonLook);

type Cubic = Route['segments'][number];

const neon = (body: string, direction = 'LR'): FlowLayout => {
  const { diagram, diagnostics } = parse(`---\nlook: neon\n---\nflowchart ${direction}\n${body}\n`);
  expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  return layout(diagram) as FlowLayout;
};

/** The gap between a box and the tip of a head (14), and the head's length (24). */
const NEEDED = 38;

interface End {
  edge: string;
  /** The straight line from the box back to the first turn. */
  straight: number;
  /** How round that turn is drawn; undefined where there is none, or where a junction is square on purpose. */
  radius: number | undefined;
}

const isStraight = (s: Cubic): boolean => {
  const dx = s.p1.x - s.p0.x;
  const dy = s.p1.y - s.p0.y;
  return [s.c1, s.c2].every((c) => Math.abs((c.x - s.p0.x) * dy - (c.y - s.p0.y) * dx) < 0.5);
};
const heading = (s: Cubic): number => Math.atan2(s.p1.y - s.p0.y, s.p1.x - s.p0.x);

/** Every end of every line that has a head. */
function endsWithHeads(l: FlowLayout): End[] {
  return l.edges.flatMap((e) => {
    if (e.from === e.to || e.edge.stroke === 'invisible') return [];
    const backwards = [...e.route.segments].reverse().map((s) => ({ p0: s.p1, c1: s.c2, c2: s.c1, p1: s.p0 }));
    return ([['head', backwards], ['tail', e.route.segments]] as const).flatMap(([side, segments]) => {
      if (e.edge[side] === 'none') return [];
      let straight = 0;
      let i = 0;
      for (; i < segments.length && isStraight(segments[i]!) && Math.abs(heading(segments[i]!) - heading(segments[0]!)) < 0.01; i++) {
        straight += Math.hypot(segments[i]!.p1.x - segments[i]!.p0.x, segments[i]!.p1.y - segments[i]!.p0.y);
      }
      const turn = segments[i] && !isStraight(segments[i]!) ? segments[i] : undefined;
      return [{ edge: `${e.id} ${side}`, straight, radius: turn && Math.min(Math.abs(turn.p1.x - turn.p0.x), Math.abs(turn.p1.y - turn.p0.y)) }];
    });
  });
}

const faults = (l: FlowLayout): string[] =>
  endsWithHeads(l)
    .filter((x) => x.straight < NEEDED || (x.radius !== undefined && x.radius < 9.5))
    .map((x) => `${x.edge}: straight ${x.straight.toFixed(1)}, radius ${x.radius?.toFixed(1) ?? 'none'}`);

// Lines that run back against the flow carry their head at the end the routing starts from.
const BACK = `  user[User] --> web[Web app] --> auth[Auth service]
  auth --> db[Store]
  auth --> session[Session]
  session --> web
  classDef part size:small
  class db,session part
  style auth size:main,icon:shield
  style web icon:monitor`;

const ORDER = `  person[Person] --> app[Phone app] --> api[Order service]
  api --> pay[Payment]
  api --> queue[Queue]
  queue --> cook[Kitchen]
  queue --> find[Find rider]
  find --> rider[Rider]
  cook --> tell[Messages]
  rider --> tell
  tell --> app
  classDef step size:small
  class pay,queue step
  style api size:main,icon:server`;

const RELEASE = `  dev[Author] --> repo[Store]
  repo --> build[Build]
  build --> checks{Checks pass?}
  checks -->|yes| stage[Stage]
  checks -->|no| dev
  stage --> review{Approved?}
  review -->|yes| live[Live]
  review -->|no| dev
  live --> watch[Watch]
  watch -.->|warn| dev
  style dev icon:user
  style build icon:package
  style live icon:rocket,size:main`;

const BOTH_WAYS = `  a[Alpha] <--> b[Beta]
  a <--> c[Gamma]
  b o--o d[Delta]
  c --x d
  d <--> a
  e[Epsilon] <--> d`;

describe('neon line ends', () => {
  it.each(['LR', 'RL', 'TD', 'BT'].flatMap((direction) => [['lines back', direction, BACK], ['a long way back', direction, ORDER], ['three ways back', direction, RELEASE], ['heads at both ends', direction, BOTH_WAYS]]))(
    'leave room for every head: %s, %s',
    (_, direction, body) => {
      const l = neon(body!, direction);
      expect(endsWithHeads(l).length).toBeGreaterThan(3);
      // One known limit: running sideways, three lines on one side of the first box leave a step of about
      // 14 units that cannot be moved without crowding the heads. Two round corners do not fit in it.
      // The straight piece behind the head is there all the same.
      const limit = body === RELEASE && (direction === 'LR' || direction === 'RL') ? ['review->dev head'] : [];
      expect(endsWithHeads(l).filter((x) => x.straight < NEEDED)).toEqual([]);
      expect(faults(l).map((x) => x.split(':')[0])).toEqual(limit);
    },
  );

  const SEED = Number(process.env['ENDS_SEED'] ?? 20261201);
  const RUNS = Number(process.env['ENDS_RUNS'] ?? 150);

  it.each(['LR', 'RL', 'TD', 'BT'])(`keep ${NEEDED} units straight behind every head on generated files, %s (seed ${SEED})`, (direction) => {
    let state = (SEED + direction.charCodeAt(0) * 31 + direction.charCodeAt(1)) >>> 0;
    const random = (): number => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    const int = (a: number, b: number): number => a + Math.floor(random() * (b - a + 1));
    const failures: string[] = [];
    let seen = 0;
    for (let run = 0; run < RUNS; run++) {
      const count = int(5, 12);
      const groups = run % 2 ? 2 : 0;
      const home = Array.from({ length: count }, () => (groups ? int(-2, groups - 1) : -1));
      const lines = ['---', 'look: neon', '---', `flowchart ${direction}`];
      for (let k = 0; k < count; k++) if (home[k]! < 0) lines.push(`n${k}[Box ${k}]`);
      for (let g = 0; g < groups; g++) lines.push(`subgraph g${g} [Group ${g}]`, ...home.flatMap((h, k) => (h === g ? [`n${k}[Box ${k}]`] : [])), 'end');
      const arrow = (a: number, b: number): string => {
        const kind = random();
        const op = kind < 0.08 ? '<-->' : kind < 0.12 ? 'o--o' : kind < 0.16 ? '--x' : kind < 0.2 ? '---' : '-->';
        return `n${a} ${op}${random() < 0.2 ? '|yes please|' : ''} n${b}`;
      };
      for (let k = 1; k < count; k++) lines.push(arrow(int(0, k - 1), k));
      for (let k = int(0, 3); k > 0; k--) lines.push(arrow(int(0, count - 1), int(0, count - 1)));
      for (let k = 0; k < count; k++) {
        const kind = int(0, 9);
        if (kind < 3) lines.push(`style n${k} icon:user,size:${['main', 'small', 'small'][kind]}`);
        else if (kind === 3) lines.push(`n${k}{Pick ${k}?}`);
      }
      const text = lines.join('\n');
      const found = endsWithHeads(layout(parse(text).diagram) as FlowLayout);
      seen += found.length;
      const short = found.filter((x) => x.straight < NEEDED);
      if (short.length > 0) failures.push(`run ${run}: ${short.map((x) => `${x.edge} ${x.straight.toFixed(1)}`).join(', ')}\n${text}`);
    }
    expect(seen).toBeGreaterThan(RUNS * 4);
    expect(failures.length, `seed ${SEED}, ${failures.length} files:\n${failures.slice(0, 2).join('\n')}`).toBe(0);
  }, 120_000);
});
