/** Sequence diagrams. */
import type { SequenceLayout } from '../layout/types.js';
import { measure } from '../layout/text.js';
import type { Frame } from '../timeline/index.js';
import type { RenderHooks } from './options.js';
import { shapeMarkup } from './shapes.js';
import { esc, n2, textBlock } from './text.js';

function participantHead(p: SequenceLayout['participants'][number], y: number): string {
  const { width: w, height: h, x } = p;
  const label = textBlock(p.lines, x, y + h / 2, 18);
  switch (p.participant.kind) {
    case 'actor':
      return `<g class="vc-node" data-vc-participant="${esc(p.participant.id)}"><g transform="translate(${n2(x)},${n2(y + 10)})" style="fill:none;stroke:var(--vc-fg);stroke-width:1.6"><circle cx="0" cy="0" r="6"/><path d="M0,6v12M-9,11h18M0,18l-7,9M0,18l7,9"/></g>${textBlock(p.lines, x, y + h - 2, 18)}</g>`;
    case 'database':
      return `<g class="vc-node" data-vc-participant="${esc(p.participant.id)}" transform="translate(${n2(x)},${n2(y + h / 2)})">${shapeMarkup({ shape: 'cylinder', width: w, height: h })}${textBlock(p.lines, 0, 3, 18)}</g>`;
    default:
      return `<g class="vc-node" data-vc-participant="${esc(p.participant.id)}"><rect class="vc-shape" x="${n2(x - w / 2)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}" rx="6"/>${label}</g>`;
  }
}

export function renderSequenceStructure(l: SequenceLayout, id: string, autonumber: boolean, frame?: Frame, hooks?: RenderHooks): string {
  let out = '<g class="vc-frames">';
  for (const f of l.frames) {
    const r = f.rect;
    const kind = f.frame.kind === 'rect' ? '' : f.frame.kind;
    const tabW = Math.max(34, measure(kind, 11, 200).width + 16);
    const hidden = frame && !frame.revealed[f.frame.id] ? ' data-hidden=""' : '';
    out += `<g class="vc-frame vc-reveal" data-vc-reveal="${f.frame.id}"${hidden}><rect class="vc-frame-box" x="${n2(r.x)}" y="${n2(r.y)}" width="${n2(r.width)}" height="${n2(r.height)}" rx="4"/>`;
    if (kind) {
      out += `<path d="M${n2(r.x)},${n2(r.y)}h${n2(tabW)}v12l-6,6h${n2(-tabW + 6)}z"/><text class="vc-frame-kind" x="${n2(r.x + 6)}" y="${n2(r.y + 9)}">${esc(kind)}</text>`;
      if (f.frame.label) out += `<text x="${n2(r.x + tabW + 8)}" y="${n2(r.y + 10)}">[${esc(f.frame.label)}]</text>`;
    }
    out += hooks?.reveal?.(f.frame.id) ?? '';
    for (const s of f.sectionYs) {
      out += `<line x1="${n2(r.x)}" x2="${n2(r.x + r.width)}" y1="${n2(s.y)}" y2="${n2(s.y)}"/>`;
      if (s.label) out += `<text x="${n2(r.x + 8)}" y="${n2(s.y + 10)}">[${esc(s.label)}]</text>`;
    }
    out += '</g>';
  }
  out += '</g><g class="vc-lifelines">';
  for (const p of l.participants) out += `<line class="vc-lifeline" x1="${n2(p.x)}" x2="${n2(p.x)}" y1="${n2(l.lifelineTop)}" y2="${n2(l.lifelineBottom)}"/>`;
  out += '</g><g class="vc-activations">';
  for (const a of l.activations) out += `<rect class="vc-activation" x="${n2(a.x - 5)}" y="${n2(a.y1)}" width="10" height="${n2(Math.max(8, a.y2 - a.y1))}"/>`;
  out += '</g><g class="vc-participants">';
  for (const p of l.participants) out += participantHead(p, p.headY) + participantHead(p, p.footY);
  out += '</g><g class="vc-messages">';
  for (const m of l.messages) {
    const marker =
      m.message.head === 'arrow' ? `${id}-msg` : m.message.head === 'cross' ? `${id}-msg-cross` : m.message.head === 'async' ? `${id}-msg-async` : `${id}-msg-open`;
    const progress = frame ? frame.messages[m.index] : 1;
    const past = frame?.earlier?.[m.index];
    const state = progress === undefined ? 'pending' : progress < 1 ? 'sending' : 'sent';
    // Only a solid line is measured as 1 long, to be drawn in. A dotted one keeps its own length, and its dashes end on the head.
    const solid = m.message.stroke === 'solid';
    const ruler = solid ? '' : ` stroke-dashoffset="${n2(m.self ? -93 : 7 - Math.abs(m.x2 - m.x1))}"`;
    const dash = solid && progress !== undefined && progress < 1 ? ` stroke-dasharray="1" stroke-dashoffset="${n2(1 - progress)}"` : '';
    const hook = hooks?.message?.(m.index) ?? {};
    out += `<g class="vc-msg" data-vc-msg="${m.index}" data-stroke="${m.message.stroke}" data-state="${state}"${past ? ' data-past=""' : ''}>`;
    out += `<path class="vc-msg-path" d="${m.path}"${solid ? ' pathLength="1"' : ruler}${dash}${hook.pathAttrs ?? ''} marker-end="url(#${marker}${past ? '-g' : ''})">${hook.pathChildren ?? ''}${hook.past?.[0] ?? ''}</path>`;
    if (hook.past) out += `<path class="vc-msg-path vc-past" d="${m.path}"${ruler} marker-end="url(#${marker}-g)" opacity="0">${hook.past[1]}</path>`;
    if (m.labelLines.length > 0) {
      const top = m.labelY - (m.labelLines.length - 1) * 16;
      out += `<text class="vc-msg-label">${m.labelLines.map((line, i) => `<tspan x="${n2(m.labelX)}" y="${n2(top + i * 16)}"${m.self ? ' text-anchor="start"' : ''}>${esc(line)}</tspan>`).join('')}</text>`;
    }
    if (autonumber) out += `<g class="vc-num"><circle cx="${n2(m.x1)}" cy="${n2(m.y)}" r="8"/><text x="${n2(m.x1)}" y="${n2(m.y)}">${m.number}</text></g>`;
    out += hook.inner ?? '';
    out += '</g>';
  }
  out += '</g><g class="vc-seq-notes">';
  for (const n of l.notes) {
    const hidden = frame && !frame.revealed[n.note.id] ? ' data-hidden=""' : '';
    out += `<g class="vc-note vc-reveal" data-vc-reveal="${n.note.id}"${hidden}><rect x="${n2(n.rect.x)}" y="${n2(n.rect.y)}" width="${n2(n.rect.width)}" height="${n2(n.rect.height)}" rx="4"/>${textBlock(n.lines, n.rect.x + n.rect.width / 2, n.rect.y + n.rect.height / 2, 16)}${hooks?.reveal?.(n.note.id) ?? ''}</g>`;
  }
  out += '</g>';
  return out;
}

export function renderSequenceDynamic(l: SequenceLayout, frame: Frame): string {
  let out = '';
  for (const [key, progress] of Object.entries(frame.messages)) {
    if (progress >= 1) continue;
    const m = l.messages[Number(key)];
    if (!m) continue;
    let x: number;
    let y = m.y;
    if (m.self) {
      const t = progress;
      x = m.x1 + Math.sin(t * Math.PI) * 44;
      y = m.y + t * 30;
    } else {
      x = m.x1 + (m.x2 - m.x1) * progress;
    }
    out += `<g class="vc-token" transform="translate(${n2(x)},${n2(y)})"><circle class="vc-token-halo" r="10"/><circle class="vc-token-dot" r="5"/></g>`;
  }
  return out;
}

// ── Array ────────────────────────────────────────────────
