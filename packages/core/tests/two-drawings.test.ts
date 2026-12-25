/**
 * Two drawings in one page share one cascade. A neon drawing's stylesheet must
 * neither repaint a drawing that is not neon nor take values from one.
 */
import { describe, expect, it } from 'vitest';
import { layout, parse, renderAnimatedSvg, renderSvg } from '../src/index.js';
import { neon, registerLook } from '../src/neon.js';

registerLook(neon);

const BODY = `flowchart LR
  a[Start] --> b(Check):::success
  subgraph g [Parts]
    b
  end
  classDef accent stroke:#abcdef
  b:::accent
  style a accent:orange,icon:rocket
  scenario s
    caption Starting
    a -> b : ask
    a is done
    b is error
    note b : here
`;
const NEON = `---\nlook: neon\ntitle: T\n---\n${BODY}`;

const draw = (text: string, theme: 'light' | 'dark' | 'auto', animated = false): string => {
  const d = parse(text).diagram;
  return animated ? renderAnimatedSvg(d, { theme }) : renderSvg(d, layout(d), { theme });
};
const sheet = (svg: string): string => /<style>([\s\S]*?)<\/style>/.exec(svg)![1]!;

/** Each rule as its selectors and the names it declares; `@media` wrappers are opened, keyframes left out. */
function rules(css: string): Array<{ selector: string; names: string[]; values: Map<string, string> }> {
  const flat = css.replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*\}/g, '').replace(/@media[^{]+\{((?:[^{}]*\{[^{}]*\})*)\}/g, '$1');
  return [...flat.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap((m) =>
    m[1]!.split(',').map((selector) => {
      const values = new Map(m[2]!.split(';').filter((x) => x.includes(':')).map((x) => [x.slice(0, x.indexOf(':')).trim(), x.slice(x.indexOf(':') + 1).trim()]));
      return { selector: selector.trim(), names: [...values.keys()], values };
    }),
  );
}
/** Selector strength: ids are not used, so classes and attributes, then element names. */
function strength(selector: string): [number, number] {
  const bare = selector.replace(/:where\([^)]*\)/g, '');
  const classes = (bare.match(/\.[A-Za-z][\w-]*|\[[^\]]*\]|:root/g) ?? []).length;
  const elements = (bare.replace(/\[[^\]]*\]/g, '').match(/(^|[ >])[a-z]+/g) ?? []).length;
  return [classes, elements];
}
const stronger = (a: string, b: string): boolean => {
  const [x, y] = [strength(a), strength(b)];
  return x[0] > y[0] || (x[0] === y[0] && x[1] > y[1]);
};
/** The selector with what picks out one drawing or neon taken away: the part both sheets share. */
const shared = (selector: string): string => selector.replace(/^svg(?=[.\[])|\.vc-neon|\[data-vc-id="[^"]*"\]/g, '').replace(/(\.vc)+(?![\w-])/g, '.vc').replace(/\s+/g, ' ').trim();

describe('a neon drawing and a plain one in one page', () => {
  for (const theme of ['light', 'dark', 'auto'] as const)
    for (const animated of [false, true]) {
      const where = `${theme}${animated ? ', animated' : ''}`;
      const neon = rules(sheet(draw(NEON, theme, animated)));
      const plain = rules(sheet(draw(BODY, theme, animated)));

      it(`${where}: no rule of the neon drawing can match a plain drawing`, () => {
        expect(neon.filter((r) => !r.selector.includes('.vc-neon')).map((r) => r.selector)).toEqual([]);
      });

      it(`${where}: every value a plain rule would give the neon drawing, a stronger rule of its own gives`, () => {
        const unanswered = plain
          // A rule that shuts neon drawings out cannot repaint one.
          .filter((p) => !p.selector.includes('data-vc-id') && !p.selector.includes('.vc-ambient') && !p.selector.includes(':not(.vc-neon)') && !/vc-past|data-past/.test(p.selector) && !/data-vc-theme="(auto|light)"/.test(p.selector))
          .flatMap((p) =>
            p.names
              // Names only the black and white look has; the next test shows the neon drawing never reads them.
              .filter((n) => !/^--vc-(active|active-soft|active-glow|on-active|orange|red-glow)$/.test(n))
              .filter((n) => !neon.some((r) => shared(r.selector) === shared(p.selector) && r.names.includes(n) && stronger(r.selector, p.selector)))
              // Or the neon drawing never says anything else for that name, so there is nothing to repaint.
              .filter((n) => !neon.filter((r) => r.names.includes(n)).every((r) => r.values.get(n) === p.values.get(n)) || !neon.some((r) => r.names.includes(n)))
              .map((n) => `${p.selector} ${n}`),
          );
        expect(unanswered).toEqual([]);
      });

      it(`${where}: the neon drawing reads no value that only another drawing defines`, () => {
        const svg = draw(NEON, theme, animated);
        const defined = new Set(rules(sheet(svg)).flatMap((r) => r.names).concat([...svg.matchAll(/(--vc-[\w-]+):/g)].map((m) => m[1]!)));
        const read = [...svg.matchAll(/var\((--vc-[\w-]+)\)/g)].map((m) => m[1]!);
        expect(read.filter((n) => !defined.has(n))).toEqual([]);
      });
    }

  it('two neon drawings keep their own canvas colours', () => {
    const all = rules(sheet(draw(NEON, 'dark')));
    const rule = all.find((r) => r.selector.includes('data-vc-id') && r.names.includes('--vc-bg'))!;
    // A neon drawing is always dark: the rules for the other themes never match it.
    const base = all.filter((r) => !r.selector.includes('data-vc-id') && !/"(auto|light)"/.test(r.selector) && r.names.includes('--vc-bg'));
    for (const b of base) expect(stronger(rule.selector, b.selector)).toBe(true);
  });
});

/** A file's own colour for a built-in class, and an accent on a box that also has one. */
const OWN = `flowchart LR
  a[A]:::success --> b[B]:::danger
  classDef success stroke:#123456,fill:#654321
  style b accent:orange
`;
const OTHER = 'flowchart LR\n  x[X] --> y[Y]\n';

describe('what a drawing says about itself holds whatever follows it', () => {
  for (const [name, mine, theirs] of [
    ['a plain drawing, another plain one after it', OWN, OTHER],
    ['a neon drawing, another neon one after it', NEON, `---\nlook: neon\n---\n${OTHER}`],
  ] as const)
    it(name, () => {
      const own = rules(sheet(draw(mine, 'dark'))).filter((r) => r.selector.includes('data-vc-id'));
      const after = rules(sheet(draw(theirs, 'dark'))).filter((r) => !r.selector.includes('data-vc-id'));
      const lost = own.flatMap((mineRule) =>
        after
          // The same elements, by the same last part of the selector.
          .filter((o) => shared(o.selector) === shared(mineRule.selector) || shared(o.selector) === `.vc ${shared(mineRule.selector)}`)
          .flatMap((o) => mineRule.names.filter((n) => o.names.includes(n) && !stronger(mineRule.selector, o.selector)).map((n) => `${mineRule.selector} ${n} against ${o.selector}`)),
      );
      expect(own.length).toBeGreaterThan(0);
      expect(lost).toEqual([]);
    });

  it('and a state still outranks the file\'s own colour of its box', () => {
    const all = rules(sheet(draw(OWN, 'dark')));
    const own = all.find((r) => r.selector.includes('data-vc-id') && r.selector.endsWith('.vc-c-success>.vc-shape'))!;
    const state = all.find((r) => r.selector.startsWith('.vc .vc-node[data-state="done"]'))!;
    expect(stronger(state.selector, own.selector)).toBe(true);
  });
});

describe('default ids', () => {
  const idOf = (text: string, theme: 'light' | 'dark'): string => /data-vc-id="([^"]+)"/.exec(draw(text, theme))![1]!;
  it('differ between drawings that differ only in theme, or only in a colour the layout does not carry', () => {
    const plain = 'flowchart LR\n  a[A]:::mine --> b[B]\n';
    expect(idOf(plain, 'light')).not.toBe(idOf(plain, 'dark'));
    expect(idOf(`${plain}  classDef mine fill:#111111\n`, 'dark')).not.toBe(idOf(`${plain}  classDef mine fill:#222222\n`, 'dark'));
  });
  it('are the same for the same drawing', () => {
    expect(idOf('flowchart LR\n  a --> b\n', 'dark')).toBe(idOf('flowchart LR\n  a --> b\n', 'dark'));
  });
});
