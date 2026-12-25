// @vitest-environment jsdom
/** The player's own colours: black and white, and navy with sky blue for a neon diagram. */
import { describe, expect, it } from 'vitest';
import { createPlayer } from '../src/browser.js';
import { neon, registerLook } from '../src/neon.js';

registerLook(neon);

const PLAIN = 'flowchart LR\n  a --> b\nscenario one\n  a -> b';
const NEON = `---\nlook: neon\n---\n${PLAIN}`;

const mount = (source: string, theme: 'light' | 'dark' | 'auto' = 'dark') => {
  const host = document.createElement('div');
  const player = createPlayer(host, source, { autoplay: false, theme });
  return { player, root: host.querySelector('.vc-player')!, css: document.getElementById('vc-player-css')!.textContent! };
};
/** The variables a rule sets, by its selector at the start of a line. */
const vars = (css: string, selector: string): Record<string, string> => {
  const start = css.indexOf(`\n${selector}{`) + selector.length + 2;
  expect(start, selector).toBeGreaterThan(selector.length + 1);
  return Object.fromEntries([...css.slice(start, css.indexOf('}', start)).matchAll(/(--vc-[a-z0-9-]+):([^;]+)/g)].map((m) => [m[1]!, m[2]!.trim()]));
};

describe('player colours', () => {
  it('are black and white, light and dark', () => {
    const { css } = mount(PLAIN);
    expect(vars(css, '.vc-player')).toMatchObject({ '--vc-text': '#121212', '--vc-muted': '#5c5c5c', '--vc-surface': '#fff', '--vc-surface-2': '#f5f5f5', '--vc-border': '#ddd', '--vc-track': '#d5d5d5', '--vc-accent': '#121212', '--vc-accent-soft': '#e4e4e4', '--vc-on-accent': '#fff' });
    expect(vars(css, '.vc-player[data-vc-theme=dark]')).toEqual({ '--vc-text': '#ededed', '--vc-muted': '#969696', '--vc-surface': '#0a0a0a', '--vc-surface-2': '#000', '--vc-border': '#222', '--vc-track': '#2a2a2a', '--vc-accent': '#ededed', '--vc-accent-soft': '#1f1f1f', '--vc-on-accent': '#000' });
  });

  it('stay navy and sky blue for a neon diagram, by a rule no stronger than the dark one and after it', () => {
    const { css, root } = mount(NEON, 'light');
    expect(root.getAttribute('data-vc-theme')).toBe('dark');
    expect(root.hasAttribute('data-vc-neon')).toBe(true);
    expect(vars(css, '.vc-player[data-vc-neon]')).toMatchObject({ '--vc-text': '#e6e9f2', '--vc-surface': '#0d111b', '--vc-accent': '#38bdf8', '--vc-on-accent': '#04121c' });
    expect(css.indexOf('\n.vc-player[data-vc-neon]{')).toBeGreaterThan(css.indexOf('\n.vc-player[data-vc-theme=dark]{'));
  });

  it('move the neon mark when the source changes', () => {
    const { player, root } = mount(NEON);
    player.setSource(PLAIN);
    expect(root.hasAttribute('data-vc-neon')).toBe(false);
    player.setSource(NEON);
    expect(root.hasAttribute('data-vc-neon')).toBe(true);
  });

  it('give the new outlines, rings and thumb to no neon player', () => {
    const { css } = mount(PLAIN);
    const rule = (end: string): string => css.split('\n').find((line) => line.endsWith(end))!;
    for (const end of ['{outline:1px solid var(--vc-muted)}', '.vc-toggle-thumb{background:var(--vc-muted)}', '{background:var(--vc-on-accent)}', '{outline:1px solid var(--vc-text);outline-offset:-1px}', '.vc-progress-tick:not([data-done]){background:var(--vc-muted)}']) {
      expect(rule(end), end).toContain(':not([data-vc-neon])');
    }
    expect(css).toContain('.vc-player:where(:not([data-vc-neon])) .vc-btn[data-primary]:focus-visible,.vc-player:where(:not([data-vc-neon])) .vc-speed .vc-chip[aria-checked=true]:focus-visible{box-shadow:var(--vc-ring)}');
    // The track outlines add no strength: a rule of the host page's own for the track still wins.
    expect(rule('{outline:1px solid var(--vc-muted)}')).toBe(':where(.vc-player:not([data-vc-neon])) .vc-toggle-track,:where(.vc-player:not([data-vc-neon])) .vc-progress-track{outline:1px solid var(--vc-muted)}');
  });

  it('moves the grey of a sequence story with the playing', () => {
    const state = (): string[] => [...document.querySelectorAll('.vc-msg')].map((g) => `${g.getAttribute('data-state')}${g.hasAttribute('data-past') ? ' earlier' : ''} ${/-g\)$/.test(g.querySelector('path')!.getAttribute('marker-end')!) ? 'grey head' : 'head'}`);
    const host = document.createElement('div');
    document.body.replaceChildren(host);
    const p = createPlayer(host, 'sequenceDiagram\n  A->>B: one\n  B-->>A: two\n  A->>B: three', { autoplay: false });
    p.step(1);
    expect(state()).toEqual(['sent head', 'pending head', 'pending head']);
    p.step(1);
    expect(state()).toEqual(['sent earlier grey head', 'sent head', 'pending head']);
    p.step(-1);
    expect(state()).toEqual(['sent head', 'pending head', 'pending head']);
    p.seek(p.timeline.duration);
    expect(state()).toEqual(['sent earlier grey head', 'sent earlier grey head', 'sent head']);
  });
});

