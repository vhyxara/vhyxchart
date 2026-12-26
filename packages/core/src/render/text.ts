/** Text and numbers in SVG. */


/** Escapes text for XML. */
export function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export const n2 = (x: number): string => String(Math.round(x * 100) / 100);

/** Stable short hash for default ids. */
export function hashId(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `vc${(h >>> 0).toString(36)}`;
}

/** Multi-line centred text. */
export function textBlock(lines: readonly string[], x: number, y: number, lineHeight: number, cls = ''): string {
  if (lines.length === 0) return '';
  const top = y - ((lines.length - 1) * lineHeight) / 2;
  const tspans = lines.map((l, i) => `<tspan x="${n2(x)}" y="${n2(top + i * lineHeight)}">${esc(l)}</tspan>`).join('');
  return `<text${cls ? ` class="${cls}"` : ''}>${tspans}</text>`;
}
