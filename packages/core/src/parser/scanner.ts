/** Reads one line of a flowchart: boxes, their shapes and the arrows between them. */
import type { EdgeHead, EdgeStroke, NodeShape } from '../model.js';
import { normaliseLabel } from './common.js';
import { type Range } from './positions.js';

export interface NodeRef {
  id: string;
  label?: string;
  shape?: NodeShape;
  classes: string[];
  /** Offsets within the statement. */
  at: { id: Range; shape?: Range; label?: Range; classes?: Range };
}

export interface EdgeOp {
  /** Offsets within the statement. */
  at: { operator: Range; label?: Range; form?: 'pipe' | 'inline' };
  stroke: EdgeStroke;
  head: EdgeHead;
  tail: EdgeHead;
  label?: string;
}

const SHAPES: ReadonlyArray<{ open: string; close: string; shape: NodeShape }> = [
  { open: '(((', close: ')))', shape: 'doublecircle' },
  { open: '((', close: '))', shape: 'circle' },
  { open: '([', close: '])', shape: 'stadium' },
  { open: '[(', close: ')]', shape: 'cylinder' },
  { open: '[[', close: ']]', shape: 'subroutine' },
  { open: '[/', close: '/]', shape: 'parallelogram' },
  { open: '[/', close: '\\]', shape: 'trapezoid' },
  { open: '[\\', close: '\\]', shape: 'parallelogram-alt' },
  { open: '[\\', close: '/]', shape: 'trapezoid-alt' },
  { open: '{{', close: '}}', shape: 'hexagon' },
  { open: '[', close: ']', shape: 'rect' },
  { open: '(', close: ')', shape: 'round' },
  { open: '{', close: '}', shape: 'diamond' },
  { open: '>', close: ']', shape: 'asymmetric' },
];

const ID_CHAR = /[A-Za-z0-9_À-￿$]/;

export class Scanner {
  pos = 0;
  constructor(readonly text: string) {}

  skipSpace(): void {
    while (this.pos < this.text.length && /\s/.test(this.text[this.pos] ?? '')) this.pos++;
  }

  done(): boolean {
    this.skipSpace();
    return this.pos >= this.text.length;
  }

  startsWith(s: string): boolean {
    return this.text.startsWith(s, this.pos);
  }

  /** Reads a node id. Allows inner hyphens (`cart-btn`) but not `--`. */
  readId(): string | null {
    this.skipSpace();
    if (this.startsWith('[*]')) {
      this.pos += 3;
      return '[*]';
    }
    const start = this.pos;
    while (this.pos < this.text.length) {
      const ch = this.text[this.pos] ?? '';
      if (ID_CHAR.test(ch)) {
        this.pos++;
      } else if ((ch === '-' || ch === '.') && ID_CHAR.test(this.text[this.pos + 1] ?? '') && this.pos > start) {
        this.pos++;
      } else {
        break;
      }
    }
    return this.pos > start ? this.text.slice(start, this.pos) : null;
  }

  /** Reads a bracketed label and returns [label, shape]. */
  readShape(): { label: string; shape: NodeShape; at: Range; labelAt: Range } | null {
    // Several shapes share an opener (`[/` → parallelogram or trapezoid), so
    // among candidates with the longest matching opener pick the nearest closer.
    let best: { end: number; open: string; close: string; shape: NodeShape } | null = null;
    for (const s of SHAPES) {
      if (!this.startsWith(s.open)) continue;
      if (best && s.open.length < best.open.length) break;
      const bodyStart = this.pos + s.open.length;
      let end: number;
      if (this.text[bodyStart] === '"') {
        let i = bodyStart + 1;
        while (i < this.text.length && !(this.text[i] === '"' && this.text[i - 1] !== '\\')) i++;
        end = this.text.startsWith(s.close, i + 1) ? i + 1 : -1;
      } else {
        end = this.text.indexOf(s.close, bodyStart);
      }
      if (end < 0) continue;
      if (!best || end < best.end) best = { end, open: s.open, close: s.close, shape: s.shape };
    }
    if (!best) return null;
    const start = this.pos;
    const bodyStart = start + best.open.length;
    this.pos = best.end + best.close.length;
    return {
      label: normaliseLabel(this.text.slice(bodyStart, best.end)),
      shape: best.shape,
      at: { start, end: this.pos },
      labelAt: { start: bodyStart, end: best.end },
    };
  }

  readClassSuffix(): string[] {
    const out: string[] = [];
    while (this.startsWith(':::')) {
      this.pos += 3;
      const start = this.pos;
      while (this.pos < this.text.length && /[\w-]/.test(this.text[this.pos] ?? '')) this.pos++;
      out.push(this.text.slice(start, this.pos));
    }
    return out;
  }

  readNode(): NodeRef | null {
    const save = this.pos;
    const id = this.readId();
    if (id === null) {
      this.pos = save;
      return null;
    }
    const idAt = { start: this.pos - id.length, end: this.pos };
    const shape = id === '[*]' ? null : this.readShape();
    const classStart = this.pos;
    const classes = this.readClassSuffix();
    const at: NodeRef['at'] = {
      id: idAt,
      ...(shape ? { shape: shape.at, label: shape.labelAt } : {}),
      ...(this.pos > classStart ? { classes: { start: classStart, end: this.pos } } : {}),
    };
    return { id, classes, at, ...(shape ? { label: shape.label, shape: shape.shape } : {}) };
  }

  /** Reads `A & B & C`. */
  readGroup(): NodeRef[] | null {
    const first = this.readNode();
    if (!first) return null;
    const out = [first];
    for (;;) {
      const save = this.pos;
      this.skipSpace();
      if (this.text[this.pos] !== '&') {
        this.pos = save;
        return out;
      }
      this.pos++;
      const next = this.readNode();
      if (!next) {
        this.pos = save;
        return out;
      }
      out.push(next);
    }
  }

  /** Reads an edge operator with optional inline or piped label. */
  readEdge(): EdgeOp | null {
    this.skipSpace();
    const rest = this.text.slice(this.pos);
    // Inline text forms: `-- text -->`, `-. text .->`, `== text ==>`
    const inline =
      /^(<)?--\s+(.+?)\s+(-{2,}[>ox]|-{3,})(?=\s|[A-Za-z0-9_[(]|$)/.exec(rest) ??
      /^(<)?-\.\s+(.+?)\s+(\.-[>ox]?|\.+-+[>ox]?)(?=\s|[A-Za-z0-9_[(]|$)/.exec(rest) ??
      /^(<)?==\s+(.+?)\s+(={2,}[>ox]|={3,})(?=\s|[A-Za-z0-9_[(]|$)/.exec(rest);
    if (inline) {
      const closer = inline[3] ?? '';
      const start = this.pos;
      this.pos += inline[0].length;
      const written = inline[2] ?? '';
      const labelStart = start + inline[0].indexOf(written, (inline[1] ?? '').length + 2);
      return {
        at: { operator: { start, end: this.pos }, label: { start: labelStart, end: labelStart + written.length }, form: 'inline' },
        stroke: closer.includes('=') ? 'thick' : closer.includes('.') ? 'dotted' : 'solid',
        head: headOf(closer),
        tail: inline[1] ? 'arrow' : 'none',
        label: normaliseLabel(inline[2] ?? ''),
      };
    }
    const op = /^(<|o(?=[-=.])|x(?=[-=.]))?(-{2,}|={2,}|-\.+-|-\.+|~{3,})([>ox])?/.exec(rest);
    if (!op) return null;
    const body = op[2] ?? '';
    const headChar = op[3];
    // `A --- B`, `A === B`, `A -.- B` are valid without a head; `--`/`==` alone are not.
    if (!headChar && (body === '--' || body === '==')) return null;
    const start = this.pos;
    this.pos += op[0].length;
    const edge: EdgeOp = {
      at: { operator: { start, end: this.pos } },
      stroke: body.startsWith('~') ? 'invisible' : body.startsWith('=') ? 'thick' : body.includes('.') ? 'dotted' : 'solid',
      head: headChar === '>' ? 'arrow' : headChar === 'o' ? 'circle' : headChar === 'x' ? 'cross' : 'none',
      tail: op[1] === '<' ? 'arrow' : op[1] === 'o' ? 'circle' : op[1] === 'x' ? 'cross' : 'none',
    };
    this.skipSpace();
    if (this.text[this.pos] === '|') {
      const end = this.text.indexOf('|', this.pos + 1);
      if (end > 0) {
        edge.label = normaliseLabel(this.text.slice(this.pos + 1, end));
        edge.at.label = { start: this.pos + 1, end };
        edge.at.form = 'pipe';
        this.pos = end + 1;
      }
    }
    return edge;
  }
}

function headOf(closer: string): EdgeHead {
  const last = closer[closer.length - 1];
  return last === '>' ? 'arrow' : last === 'o' ? 'circle' : last === 'x' ? 'cross' : 'none';
}
