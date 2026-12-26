/** Arrays. */
import type { ArrayLayout } from '../layout/types.js';
import { measure } from '../layout/text.js';
import type { Frame } from '../timeline/index.js';
import type { RenderHooks } from './options.js';
import { esc, n2, textBlock } from './text.js';

export function renderArrayStructure(l: ArrayLayout, frame?: Frame, hooks?: RenderHooks): string {
  let out = '<g class="vc-cells">';
  const s = l.cellSize;
  for (const c of l.cells) {
    const mark = frame?.array?.marks[c.index];
    const cmp = frame?.array?.compare && frame.array.compare.includes(c.index) ? ' data-compare=""' : '';
    out += `<g class="vc-cell-g" data-vc-cell="${c.index}"${mark ? ` data-state="${mark}"` : ''}${cmp}><rect class="vc-cell" x="${n2(c.x)}" y="${n2(c.y)}" width="${s}" height="${s}" rx="8"/>${hooks?.cell?.(c.index) ?? ''}<text class="vc-index" x="${n2(c.x + s / 2)}" y="${n2(c.y + s + 12)}">${c.index}</text></g>`;
  }
  out += '</g>';
  return out;
}

export function renderArrayDynamic(l: ArrayLayout, frame: Frame, band: number): string {
  let out = '';
  const s = l.cellSize;
  const step = l.cells.length > 1 ? (l.cells[1]?.x ?? 0) - (l.cells[0]?.x ?? 0) : s;
  const x0 = l.cells[0]?.x ?? 0;
  const items = frame.array?.items ?? l.values.map((value, i) => ({ id: i, value, pos: i, lift: 0, opacity: 1 }));
  for (const it of items) {
    const x = x0 + it.pos * step + s / 2;
    const y = (l.cells[0]?.y ?? 0) + s / 2 - it.lift * s * 0.7;
    out += `<g class="vc-item" data-vc-item="${it.id}" transform="translate(${n2(x)},${n2(y)})" opacity="${n2(it.opacity)}"><text x="0" y="0">${esc(String(it.value))}</text></g>`;
  }
  const byCell = new Map<number, string[]>();
  for (const [name, idx] of Object.entries(frame.array?.pointers ?? {})) byCell.set(idx, [...(byCell.get(idx) ?? []), name]);
  for (const [idx, names] of byCell) {
    const x = x0 + idx * step + s / 2;
    out += `<g class="vc-pointer" transform="translate(${n2(x)},${n2(l.pointerY)})"><path d="M0,-12L-6,-2H6z"/><text x="0" y="8">${esc(names.join(', '))}</text></g>`;
  }
  const note = frame.notes[frame.notes.length - 1];
  if (note) {
    out += `<g class="vc-note" opacity="${n2(note.opacity)}">${textBlock(measure(note.text, 12, l.width - 40).lines, l.width / 2, l.noteY, 16)}</g>`;
  }
  void band;
  return out;
}

// ── Public ───────────────────────────────────────────────
