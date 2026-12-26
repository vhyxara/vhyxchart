import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as index from '../src/index.js';
import * as browser from '../src/browser.js';
import * as look from '../src/look-entry.js';

const NAMES = ['ICONS', 'CLASS_ACCENTS', 'iconMarkup', 'LOOK_KEYS', 'lookHint', 'lookValue', 'NEON_ACCENTS'] as const;

describe('the look entry point', () => {
  it('offers the look values the engine accepts', () => {
    for (const name of NAMES) expect(look, name).toHaveProperty(name);
    expect(look.ICONS.size).toBe(66);
    expect([...look.NEON_ACCENTS.keys()]).toEqual(['blue', 'purple', 'orange', 'green', 'red', 'gray']);
    expect(look.LOOK_KEYS).toEqual(['icon', 'badge', 'size', 'accent']);
    expect(look.CLASS_ACCENTS.get('danger')).toBe('red');
    expect(look.lookValue('icon', 'user')).toBe('user');
    expect(look.lookValue('icon', 'not-an-icon')).toBeNull();
    expect(look.lookValue('size', 'main')).toBe('main');
    expect(look.lookHint('size')).toBe('Use main, normal or small.');
    expect(look.iconMarkup('user', 0, 0, 24, '#fff')).toContain('data-vc-icon="user"');
  });

  it('is not part of the index or the browser entry, so the browser build does not carry it', () => {
    for (const name of NAMES) {
      expect(index, name).not.toHaveProperty(name);
      expect(browser, name).not.toHaveProperty(name);
    }
  });

  it('is a path of the package with its own types', () => {
    const pack = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { exports: Record<string, unknown> };
    expect(pack.exports['./look']).toEqual({ types: './dist/look-entry.d.ts', import: './dist/look-entry.js', default: './dist/look-entry.js' });
  });
});
