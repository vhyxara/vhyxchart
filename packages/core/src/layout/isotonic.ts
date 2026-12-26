/** Pool-adjacent-violators: minimise Σw(y−t)² subject to y non-decreasing. */
export function isotonic(targets: number[], weights: number[]): number[] {
  const blocks: Array<{ value: number; weight: number; count: number }> = [];
  for (let i = 0; i < targets.length; i++) {
    blocks.push({ value: targets[i] as number, weight: weights[i] as number, count: 1 });
    while (blocks.length > 1) {
      const b = blocks[blocks.length - 1] as { value: number; weight: number; count: number };
      const a = blocks[blocks.length - 2] as { value: number; weight: number; count: number };
      if (a.value <= b.value) break;
      const weight = a.weight + b.weight;
      blocks.splice(blocks.length - 2, 2, { value: (a.value * a.weight + b.value * b.weight) / weight, weight, count: a.count + b.count });
    }
  }
  const out: number[] = [];
  for (const b of blocks) for (let k = 0; k < b.count; k++) out.push(b.value);
  return out;
}
