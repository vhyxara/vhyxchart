/**
 * What a user downloads, so that the package cannot grow unnoticed. Each entry is bundled from the sources as a
 * browser build and measured with gzip at level 9. Raising a limit is a deliberate edit, with the reason in the commit.
 */
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';

const LIMITS_KB: Record<string, number> = {
  'src/index.ts': 50,
  'src/browser.ts': 58,
  'src/global.ts': 58,
  'src/look-entry.ts': 4.5,
};

async function measure(entry: string): Promise<{ kb: number; inputs: string[] }> {
  const result = await build({ entryPoints: [entry], bundle: true, minify: true, format: 'esm', target: ['es2020'], write: false, metafile: true, legalComments: 'none' });
  const output = Object.values(result.metafile.outputs)[0]!;
  return {
    kb: gzipSync(result.outputFiles[0]!.contents, { level: 9 }).length / 1000,
    inputs: Object.entries(output.inputs).filter(([, v]) => v.bytesInOutput > 0).map(([k]) => k),
  };
}

describe('size', () => {
  it.each(Object.entries(LIMITS_KB))('%s stays within %s KB', async (entry, limit) => {
    const { kb } = await measure(entry);
    expect(kb, `${entry} is ${kb.toFixed(1)} KB`).toBeLessThanOrEqual(limit);
  });
});
