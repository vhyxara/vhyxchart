/**
 * What a user downloads, so that the package cannot grow unnoticed. Each entry is bundled from the sources as a
 * browser build and measured with gzip at level 9. Raising a limit is a deliberate edit, with the reason in the commit.
 */
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';

/** What someone who turns neon on downloads: the browser entry and the look together. */
const WITH_NEON = "export * from './browser.js'; export * from './neon.js';";

const LIMITS_KB: Record<string, number> = {
  'src/index.ts': 38,
  'src/browser.ts': 46,
  'browser and neon': 61,
  'src/global.ts': 61,
  'src/look-entry.ts': 4.5,
};

async function measure(entry: string): Promise<{ kb: number; inputs: string[] }> {
  const from = entry === 'browser and neon' ? { stdin: { contents: WITH_NEON, resolveDir: 'src', loader: 'ts' as const } } : { entryPoints: [entry] };
  const result = await build({ ...from, bundle: true, minify: true, format: 'esm', target: ['es2020'], write: false, metafile: true, legalComments: 'none' });
  const output = Object.values(result.metafile.outputs)[0]!;
  return {
    kb: gzipSync(result.outputFiles[0]!.contents, { level: 9 }).length / 1000,
    inputs: Object.entries(output.inputs).filter(([, v]) => v.bytesInOutput > 0).map(([k]) => k),
  };
}

describe('size', () => {
  it.each(Object.entries(LIMITS_KB))('%s stays within %s KB', { timeout: 30_000 }, async (entry, limit) => {
    const { kb } = await measure(entry);
    expect(kb, `${entry} is ${kb.toFixed(1)} KB`).toBeLessThanOrEqual(limit);
  });

  it.each(['src/index.ts', 'src/browser.ts', 'src/look-entry.ts'])('%s holds no neon code', async (entry) => {
    const { inputs } = await measure(entry);
    expect(inputs.filter((file) => file.includes('looks/neon/'))).toEqual([]);
  });
});
