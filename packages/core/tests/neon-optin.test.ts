// @vitest-environment jsdom
/** Without `registerLook(neon)` a neon diagram is drawn as the plain one, and says so. */
import { describe, expect, it, vi } from 'vitest';
import { createPlayer } from '../src/browser.js';
import { slot } from '../src/looks/slot.js';
import { neon, registerLook } from '../src/neon.js';
import { ChartErrorCode, compileTimeline, frameAt, layout, parse, render, renderAnimatedSvg, renderMarkdown, renderSvg } from '../src/index.js';

const PLAIN = `flowchart LR
  subgraph g [Group]
    a[One] --> b[Two]
  end
  style a icon:bot,size:main
  scenario s
    a -> b : go
    b is done
`;
const NEON = `---\nlook: neon\n---\n${PLAIN}`;

const drawn = (text: string): string[] => {
  const { diagram } = parse(text);
  const timeline = compileTimeline(diagram, 0);
  return [
    renderSvg(diagram, layout(diagram), { id: 'r' }),
    renderSvg(diagram, layout(diagram), { id: 'r', frame: frameAt(timeline, timeline.duration / 2) }),
    renderAnimatedSvg(diagram, { id: 'r' }),
  ];
};

const player = (text: string): string => {
  const host = document.createElement('div');
  const p = createPlayer(host, text, { autoplay: false });
  p.seek(p.timeline.duration / 2);
  const html = host.innerHTML.replace(/vcp\d+[a-z0-9]*/g, 'vcp');
  p.destroy();
  return html;
};

describe('neon not registered', () => {
  it('warns once on the console, and in the diagnostics of render and the player', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(render(NEON).diagnostics.map((d) => d.code)).toEqual([ChartErrorCode.LOOK_NOT_REGISTERED]);
    renderMarkdown(`\`\`\`vhyx\n${NEON}\`\`\``);
    const onError = vi.fn();
    const p = createPlayer(document.createElement('div'), NEON, { autoplay: false });
    p.on('error', onError);
    expect(p.diagnostics.map((d) => d.code)).toContain(ChartErrorCode.LOOK_NOT_REGISTERED);
    p.destroy();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain("registerLook(neon)");
    // React users cannot import the core's entry when only the React package is installed.
    expect(warn.mock.calls[0]![0]).toContain('@vhyxchart/react/neon');
    warn.mockRestore();
  });

  it('draws exactly what the file without "look: neon" draws', () => {
    expect(drawn(NEON)).toEqual(drawn(PLAIN));
    expect(player(NEON)).toEqual(player(PLAIN));
  });

  it('names what to add when a neon layout is drawn where neon is not registered', () => {
    const { diagram } = parse(NEON);
    registerLook(neon);
    const made = layout(diagram);
    delete slot.neon;
    expect(() => renderSvg(diagram, made)).toThrow('registerLook(neon)');
  });

  it('draws a plain layout wholly plain, even when neon is registered after it was made', () => {
    const { diagram } = parse(NEON);
    const made = layout(diagram);
    const before = renderSvg(diagram, made, { id: 'r' });
    registerLook(neon);
    expect(renderSvg(diagram, made, { id: 'r' })).toBe(before);
    delete slot.neon;
  });
});
