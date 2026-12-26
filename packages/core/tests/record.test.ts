// @vitest-environment jsdom
/**
 * The record of what the engine draws, so that moving code cannot change it unnoticed. Every diagram in `fixtures/`
 * (and, for flowcharts, its neon form) is drawn as SVG, animated SVG and player markup. A deliberate change to the
 * output is recorded with `vitest run tests/record.test.ts -u`, and the difference is part of the commit.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as index from '../src/index.js';
import * as browser from '../src/browser.js';
import * as look from '../src/look-entry.js';
import * as neonEntry from '../src/neon.js';
import pkg from '../package.json';
import { neon, registerLook } from '../src/neon.js';

registerLook(neon);

const dir = join(process.cwd(), 'tests/fixtures');
const sources = readdirSync(dir)
  .filter((f) => f.endsWith('.vhyx'))
  .sort()
  .flatMap((file) => {
    const text = readFileSync(join(dir, file), 'utf8');
    const name = file.replace(/\.vhyx$/, '');
    const { diagram } = index.parse(text);
    const plain: [string, string] = [name, text];
    if (diagram.kind !== 'flow') return [plain];
    const neon = text.startsWith('---\n') ? text.replace('---\n', '---\nlook: neon\n') : `---\nlook: neon\n---\n${text}`;
    return [plain, [`${name} (neon)`, neon] as [string, string]];
  });

const hash = (s: string): string => createHash('sha256').update(s).digest('hex').slice(0, 16);
/** Markup and stylesheet apart, so that a change shows which of the two moved. */
const both = (raw: string): string => {
  // Players number their ids in the order they are made, which is not part of the drawing.
  const svg = raw.replace(/vcp\d+/g, 'vcp');
  const css = svg.match(/<style>[\s\S]*?<\/style>/g)?.join('') ?? '';
  return `${hash(svg.replace(/<style>[\s\S]*?<\/style>/g, ''))} css:${hash(css)}`;
};

function record(text: string): Record<string, string> {
  const { diagram } = index.parse(text);
  const lay = index.layout(diagram);
  const tl = index.compileTimeline(diagram, 0);
  const out: Record<string, string> = {};
  for (const theme of ['light', 'dark', 'auto'] as const) out[`svg ${theme}`] = both(index.renderSvg(diagram, lay, { id: 'r', theme }));
  out['svg 16:9 bare'] = both(index.renderSvg(diagram, lay, { id: 'r', aspect: 16 / 9, background: false }));
  for (let i = 0; i <= 10; i++) out[`frame ${i}`] = both(index.renderSvg(diagram, lay, { id: 'r', frame: index.frameAt(tl, (tl.duration * i) / 10) }));
  // The middle of every step, so that no caption or state is missed between the even samples.
  tl.steps.forEach((step, i) => (out[`step ${i}`] = both(index.renderSvg(diagram, lay, { id: 'r', frame: index.frameAt(tl, (step.start + step.end) / 2) }))));
  out['animated'] = both(index.renderAnimatedSvg(diagram, { id: 'r' }));
  out['animated all, light'] = both(index.renderAnimatedSvg(diagram, { id: 'r', scenario: 'all', theme: 'light' }));
  out['renderMarkdown'] = both(index.renderMarkdown(`\`\`\`vhyx\n${text}\n\`\`\`\n`));
  out['render()'] = both(index.render(text, { id: 'r' }).svg);

  const host = document.createElement('div');
  document.body.append(host);
  const player = browser.createPlayer(host, text, { autoplay: false });
  for (let i = 0; i <= 10; i++) {
    player.seek((player.timeline.duration * i) / 10);
    out[`player ${i}`] = both(host.innerHTML);
  }
  out['player toSvg'] = both(player.toSvg());
  player.destroy();
  host.remove();
  return out;
}

describe('the record', () => {
  it.each(sources)('%s is drawn as before', async (name, text) => {
    expect(index.parse(text).diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    const lines = Object.entries(record(text)).map(([k, v]) => `${k}: ${v}`);
    await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot(`record/${name.replace(/[ ()]+/g, '-').replace(/-$/, '')}.txt`);
  });

  it('the player injects the same stylesheet', async () => {
    const css = [...document.head.querySelectorAll('style')].map((s) => s.textContent).join('\n');
    expect(css.length).toBeGreaterThan(1000);
    await expect(`${css.replace(/\}/g, '}\n')}`).toMatchFileSnapshot('record/player.css');
  });

  it('the public surface is as before', async () => {
    const surface = {
      index: Object.keys(index).sort(),
      browser: Object.keys(browser).sort(),
      look: Object.keys(look).sort(),
      neon: Object.keys(neonEntry).sort(),
      exports: pkg.exports,
      sideEffects: pkg.sideEffects,
    };
    await expect(`${JSON.stringify(surface, null, 2)}\n`).toMatchFileSnapshot('record/surface.json');
  });
});
