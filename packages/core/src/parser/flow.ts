import { ChartErrorCode } from '../errors.js';
import type {
  ClassDefs,
  DiagramConfig,
  Direction,
  EdgeHead,
  EdgeStroke,
  FlowDiagram,
  FlowEdge,
  FlowGroup,
  FlowNode,
  NodeLook,
  NodeShape,
  Scenario,
} from '../model.js';
import { Diagnostics, normaliseLabel, splitIds, unquote, type SourceLine } from './common.js';
import { parseStepBlock } from './steps.js';
import { inOrder, trimmed, type DeclarationPosition, type FlowPositions, type Range, type StatementKind, type StepBlockPosition } from './positions.js';
import { isLookKey, lookHint, lookValue, LOOK_KEYS, type LookKey } from '../icons/values.js';

interface NodeRef {
  id: string;
  label?: string;
  shape?: NodeShape;
  classes: string[];
  /** Offsets within the statement. */
  at: { id: Range; shape?: Range; label?: Range; classes?: Range };
}

interface EdgeOp {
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

class Scanner {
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

/**
 * Splits on commas outside brackets, so `fill:rgb(255,0,0)` stays whole.
 * Text with unbalanced brackets is split on every comma.
 */
function splitStyleParts(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length && depth >= 0; i++) {
    const ch = text[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === ',' && depth === 0) {
      out.push(text.slice(start, i));
      start = i + 1;
    }
  }
  if (depth !== 0) return text.split(',');
  out.push(text.slice(start));
  return out;
}

function parseStyleList(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of splitStyleParts(text)) {
    const colon = part.indexOf(':');
    if (colon <= 0) continue;
    const key = part.slice(0, colon).trim();
    const value = part.slice(colon + 1).trim().replace(/;$/, '');
    if (/^[a-z-]+$/i.test(key) && value) out[key] = value;
  }
  return out;
}

/** Accepted look settings of one `classDef` or `style` target, with the line that set each. */
type LookDecls = Map<LookKey, { value: string; line: number }>;

/** Records the accepted look settings of a declaration and warns about the others. */
function readLook(into: Map<string, LookDecls>, name: string, style: Record<string, string>, line: number, warned: Set<string>, diags: Diagnostics): void {
  for (const [key, raw] of Object.entries(style)) {
    if (!isLookKey(key)) continue;
    const value = lookValue(key, raw);
    if (value !== null) {
      const decls: LookDecls = into.get(name) ?? new Map();
      decls.set(key, { value, line });
      into.set(name, decls);
    } else if (!warned.has(`${line} ${key}`)) {
      warned.add(`${line} ${key}`);
      diags.warn(ChartErrorCode.BAD_LOOK, line, `Unknown ${key} "${raw}"`, lookHint(key));
    }
  }
}

/** Shapes that can carry an icon or a badge. */
const ICON_SHAPES: ReadonlySet<NodeShape> = new Set(['rect', 'round']);

/** Applies classes in order, then the node's own `style`. */
function resolveLooks(nodes: Iterable<FlowNode>, classLooks: Map<string, LookDecls>, nodeLooks: Map<string, LookDecls>, diags: Diagnostics): void {
  for (const node of nodes) {
    const sources = [...node.classes.map((c) => classLooks.get(c)), nodeLooks.get(node.id)];
    const found: LookDecls = new Map();
    for (const decls of sources) for (const [key, d] of decls ?? []) found.set(key, d);
    const look: Record<string, string> = {};
    for (const key of LOOK_KEYS) {
      const d = found.get(key);
      if (!d) continue;
      if ((key === 'icon' || key === 'badge') && !ICON_SHAPES.has(node.shape)) {
        diags.warn(ChartErrorCode.BAD_LOOK, d.line, `${key} is not drawn on "${node.id}": only rectangle and rounded boxes can have one`);
        continue;
      }
      look[key] = d.value;
    }
    if (Object.keys(look).length > 0) node.look = look as NodeLook;
  }
}

const HEADER = /^(flowchart|graph|flow|architecture|arch|state|statediagram(?:-v2)?)\b\s*(TB|TD|BT|LR|RL)?\s*(.*)$/i;

/** Returns true for lines that start a flow diagram. */
export function isFlowHeader(text: string): boolean {
  return HEADER.test(text);
}

/**
 * Parses a flowchart / architecture / state diagram.
 * Mermaid flowchart syntax is accepted as-is; `scenario` blocks add motion.
 */
export function parseFlow(lines: readonly SourceLine[], config: DiagramConfig, diags: Diagnostics, positions?: FlowPositions): FlowDiagram {
  const nodes = new Map<string, FlowNode>();
  const edges: FlowEdge[] = [];
  const groups: FlowGroup[] = [];
  const classDefs: ClassDefs = {};
  const classLooks = new Map<string, LookDecls>();
  const nodeLooks = new Map<string, LookDecls>();
  const lookWarned = new Set<string>();
  const scenarios: Scenario[] = [];
  const groupStack: string[] = [];
  let direction: Direction = 'TB';
  let isState = false;
  let i = 0;

  // Recording of source positions; does nothing unless they are asked for.
  const openGroups: number[] = [];
  const statement = (src: SourceLine, kind: StatementKind): number => {
    if (!positions) return -1;
    const range = { start: src.at, end: src.at + src.text.length };
    return positions.statements.push({ kind, range, line: src.line, depth: groupStack.length }) - 1;
  };
  const shift = (src: SourceLine, r: Range): Range => ({ start: src.at + r.start, end: src.at + r.end });
  /** Notes where `ref` is written; returns the mention's index. */
  const mention = (src: SourceLine, index: number, node: string, ref: NodeRef): number => {
    if (!positions) return -1;
    const { id, shape, label, classes } = ref.at;
    const end = (classes ?? shape ?? id).end;
    return (
      positions.mentions.push({
        node,
        statement: index,
        range: shift(src, { start: id.start, end }),
        id: shift(src, id),
        ...(shape ? { shape: shift(src, shape) } : {}),
        ...(label ? { label: shift(src, label) } : {}),
        ...(classes ? { classes: shift(src, classes) } : {}),
      }) - 1
    );
  };
  const declarations = (src: SourceLine, from: number): DeclarationPosition[] => {
    const out: DeclarationPosition[] = [];
    let at = from;
    for (const part of splitStyleParts(src.text.slice(from))) {
      const colon = part.indexOf(':');
      if (colon > 0) {
        out.push({
          range: trimmed(src.text, src.at, at, at + part.length),
          key: trimmed(src.text, src.at, at, at + colon),
          value: trimmed(src.text, src.at, at + colon + 1, at + part.length),
        });
      }
      at += part.length + 1;
    }
    return out;
  };

  const first = lines[0];
  const header = first ? HEADER.exec(first.text) : null;
  if (header) {
    const kind = (header[1] ?? '').toLowerCase();
    isState = kind.startsWith('state');
    const dir = (header[2] ?? '').toUpperCase();
    if (dir === 'TD' || dir === 'TB') direction = 'TB';
    else if (dir === 'BT' || dir === 'LR' || dir === 'RL') direction = dir;
    else if (kind === 'architecture' || kind === 'arch') direction = 'LR';
    const inlineTitle = (header[3] ?? '').trim();
    if (inlineTitle && !config.title) config.title = unquote(inlineTitle);
    statement(first as SourceLine, 'header');
    i = 1;
  }

  const ensureNode = (ref: NodeRef, line: number, role: 'source' | 'target'): string => {
    let id = ref.id;
    let shape: NodeShape | undefined = ref.shape;
    let label = ref.label;
    if (id === '[*]') {
      const scope = groupStack[groupStack.length - 1] ?? 'root';
      id = role === 'source' ? `__start_${scope}` : `__end_${scope}`;
      shape = role === 'source' ? 'start' : 'end';
      label = '';
    }
    const existing = nodes.get(id);
    const group = groupStack[groupStack.length - 1];
    if (existing) {
      if (label !== undefined) existing.label = label;
      if (shape !== undefined) existing.shape = shape;
      for (const c of ref.classes) if (!existing.classes.includes(c)) existing.classes.push(c);
      if (existing.group === undefined && group !== undefined) existing.group = group;
    } else {
      nodes.set(id, {
        id,
        label: label ?? id,
        shape: shape ?? (isState ? 'round' : 'rect'),
        classes: [...ref.classes],
        style: {},
        ...(group !== undefined ? { group } : {}),
        line,
      });
    }
    return id;
  };

  const addEdge = (from: string, to: string, op: EdgeOp, line: number): void => {
    const base = `${from}->${to}`;
    let id = base;
    let n = 2;
    while (edges.some((e) => e.id === id)) id = `${base}#${n++}`;
    edges.push({ id, from, to, stroke: op.stroke, head: op.head, tail: op.tail, line, ...(op.label ? { label: op.label } : {}) });
  };

  const isScenarioHeader = (text: string): boolean => /^(scenario|play|story)\b/i.test(text);

  while (i < lines.length) {
    const src = lines[i] as SourceLine;
    const { text, line } = src;
    const lower = text.toLowerCase();

    if (isScenarioHeader(text)) {
      const m = /^(?:scenario|play|story)\s*:?\s*(.*)$/i.exec(text);
      const name = unquote((m?.[1] ?? '').replace(/\s+loop$/i, '')) || `Scenario ${scenarios.length + 1}`;
      const body: StepBlockPosition | undefined = positions && { items: [], count: [] };
      const index = statement(src, 'scenario');
      const block = parseStepBlock(lines, i + 1, 'flow', diags, isScenarioHeader, body);
      scenarios.push({ name, steps: block.steps, line });
      if (positions && body) {
        const written = (m?.[1] ?? '').replace(/\s+loop$/i, '');
        const start = text.length - (m?.[1] ?? '').length;
        positions.scenarios.push({
          statement: index,
          header: { start: src.at, end: src.at + text.length },
          ...(written ? { name: { start: src.at + start, end: src.at + start + written.length } } : {}),
          body,
        });
      }
      i = block.next;
      continue;
    }

    const sub = /^subgraph\s+(.+)$/i.exec(text);
    if (sub) {
      const spec = (sub[1] ?? '').trim();
      const withLabel = /^([\w-]+)\s*\[(.*)\]$/.exec(spec);
      const id = withLabel ? (withLabel[1] ?? '') : /^[\w-]+$/.test(spec) ? spec : `group${groups.length + 1}`;
      const label = withLabel ? normaliseLabel(withLabel[2] ?? '') : normaliseLabel(spec);
      const parent = groupStack[groupStack.length - 1];
      groups.push({ id, label, classes: [], line, ...(parent !== undefined ? { parent } : {}) });
      const index = statement(src, 'group-start');
      if (positions) {
        const at = text.length - (sub[1] ?? '').length;
        const bracket = text.indexOf('[', at);
        openGroups.push(
          positions.groups.push({
            statement: index,
            start: { start: src.at, end: src.at + text.length },
            ...(withLabel || /^[\w-]+$/.test(spec) ? { id: { start: src.at + at, end: src.at + at + id.length } } : {}),
            label: withLabel ? { start: src.at + bracket + 1, end: src.at + text.length - 1 } : { start: src.at + at, end: src.at + text.length },
          }) - 1,
        );
      }
      groupStack.push(id);
      i++;
      continue;
    }
    if (lower === 'end') {
      if (groupStack.length === 0) diags.warn(ChartErrorCode.UNEXPECTED_END, line, '"end" without a matching subgraph');
      groupStack.pop();
      const index = statement(src, 'group-end');
      const closed = positions?.groups[openGroups.pop() ?? -1];
      if (closed) Object.assign(closed, { endStatement: index, end: { start: src.at, end: src.at + text.length } });
      i++;
      continue;
    }
    const dirLine = /^direction\s+(TB|TD|BT|LR|RL)$/i.exec(text);
    if (dirLine) {
      if (groupStack.length === 0) {
        const d = (dirLine[1] ?? 'TB').toUpperCase();
        direction = d === 'TD' ? 'TB' : (d as Direction);
      }
      statement(src, 'direction');
      i++;
      continue;
    }
    const classDef = /^classDef\s+([\w,-]+)\s+(.+)$/i.exec(text);
    if (classDef) {
      const style = parseStyleList(classDef[2] ?? '');
      for (const name of splitIds(classDef[1] ?? '')) {
        classDefs[name] = { ...classDefs[name], ...style };
        readLook(classLooks, name, style, line, lookWarned, diags);
      }
      const index = statement(src, 'classDef');
      if (positions) {
        const names = classDef[1] ?? '';
        const rest = text.length - (classDef[2] ?? '').length;
        positions.looks.push({
          kind: 'classDef',
          statement: index,
          range: { start: src.at, end: src.at + text.length },
          targets: inOrder(text, src.at, text.indexOf(names, 8), splitIds(names)),
          declarations: declarations(src, rest),
        });
      }
      i++;
      continue;
    }
    const cls = /^class\s+([\w,\s-]+?)\s+([\w-]+)$/i.exec(text);
    if (cls) {
      for (const id of splitIds(cls[1] ?? '')) {
        const node = nodes.get(id);
        const group = groups.find((g) => g.id === id);
        if (node && !node.classes.includes(cls[2] ?? '')) node.classes.push(cls[2] ?? '');
        else if (group) group.classes.push(cls[2] ?? '');
        else diags.warn(ChartErrorCode.UNKNOWN_NODE, line, `class: unknown box "${id}"`);
      }
      const index = statement(src, 'class');
      if (positions) {
        const ids = cls[1] ?? '';
        positions.looks.push({
          kind: 'class',
          statement: index,
          range: { start: src.at, end: src.at + text.length },
          targets: inOrder(text, src.at, text.indexOf(ids, 5), splitIds(ids)),
          className: { start: src.at + text.length - (cls[2] ?? '').length, end: src.at + text.length },
          declarations: [],
        });
      }
      i++;
      continue;
    }
    const style = /^style\s+([\w-]+)\s+(.+)$/i.exec(text);
    if (style) {
      const node = nodes.get(style[1] ?? '');
      if (node) {
        const decl = parseStyleList(style[2] ?? '');
        Object.assign(node.style, decl);
        readLook(nodeLooks, node.id, decl, line, lookWarned, diags);
      } else diags.warn(ChartErrorCode.UNKNOWN_NODE, line, `style: unknown box "${style[1]}"`);
      const index = statement(src, 'style');
      if (positions) {
        positions.looks.push({
          kind: 'style',
          statement: index,
          range: { start: src.at, end: src.at + text.length },
          targets: inOrder(text, src.at, 5, [style[1] ?? '']),
          declarations: declarations(src, text.length - (style[2] ?? '').length),
        });
      }
      i++;
      continue;
    }
    if (/^(click|linkStyle|accTitle|accDescr|title)\b/i.test(text)) {
      const t = /^title\s*:?\s*(.+)$/i.exec(text);
      if (t && !config.title) config.title = unquote(t[1] ?? '');
      statement(src, 'other');
      i++;
      continue;
    }
    // State diagram: `state "Long label" as id` and `id : description`
    const stateAlias = /^state\s+"(.+)"\s+as\s+([\w-]+)$/i.exec(text);
    if (stateAlias) {
      const alias = stateAlias[2] ?? '';
      const at = { id: { start: text.length - alias.length, end: text.length }, label: { start: text.indexOf('"') + 1, end: text.lastIndexOf('"') } };
      const ref: NodeRef = { id: alias, label: normaliseLabel(stateAlias[1] ?? ''), shape: 'round', classes: [], at };
      mention(src, statement(src, 'state'), ensureNode(ref, line, 'source'), ref);
      i++;
      continue;
    }
    if (isState) {
      const desc = /^([\w-]+)\s*:\s*(.+)$/.exec(text);
      if (desc && !/--|==|-\./.test(text)) {
        const at = { id: { start: 0, end: (desc[1] ?? '').length }, label: { start: text.length - (desc[2] ?? '').length, end: text.length } };
        const ref: NodeRef = { id: desc[1] ?? '', label: normaliseLabel(desc[2] ?? ''), classes: [], at };
        mention(src, statement(src, 'state'), ensureNode(ref, line, 'source'), ref);
        i++;
        continue;
      }
    }

    // Node / edge chain
    const scanner = new Scanner(text);
    const left = scanner.readGroup();
    if (!left) {
      statement(src, 'unknown');
      diags.error(ChartErrorCode.UNKNOWN_STATEMENT, line, `Cannot read "${text}"`, 'Examples: A[Client] --> B[API] · subgraph api [API] … end · scenario Happy path');
      i++;
      continue;
    }
    const index = statement(src, 'nodes');
    let leftIds = left.map((r) => ensureNode(r, line, 'source'));
    let leftMentions = left.map((r, k) => mention(src, index, leftIds[k] as string, r));
    let lastEdgeStart = edges.length;
    let ok = true;
    while (!scanner.done()) {
      // Trailing `: label` (state diagram style) applies to the last hop.
      if (scanner.text[scanner.pos] === ':' && scanner.text[scanner.pos + 1] !== ':') {
        const label = normaliseLabel(scanner.text.slice(scanner.pos + 1));
        for (let k = lastEdgeStart; k < edges.length; k++) {
          const e = edges[k];
          if (e) e.label = label;
          const arrow = positions?.arrows[k];
          if (arrow) Object.assign(arrow, { label: trimmed(text, src.at, scanner.pos + 1, text.length), labelForm: 'colon' });
        }
        scanner.pos = scanner.text.length;
        break;
      }
      const op = scanner.readEdge();
      if (!op) {
        ok = false;
        break;
      }
      const right = scanner.readGroup();
      if (!right) {
        ok = false;
        break;
      }
      const rightIds = right.map((r) => ensureNode(r, line, 'target'));
      lastEdgeStart = edges.length;
      const rightMentions = right.map((r, k) => mention(src, index, rightIds[k] as string, r));
      for (const [x, a] of leftIds.entries()) {
        for (const [y, b] of rightIds.entries()) {
          addEdge(a, b, op, line);
          positions?.arrows.push({
            statement: index,
            from: leftMentions[x] as number,
            to: rightMentions[y] as number,
            operator: shift(src, op.at.operator),
            ...(op.at.label ? { label: shift(src, op.at.label), labelForm: op.at.form ?? 'pipe' } : {}),
          });
        }
      }
      leftIds = rightIds;
      leftMentions = rightMentions;
    }
    if (!ok) {
      diags.error(
        ChartErrorCode.UNKNOWN_STATEMENT,
        line,
        `Cannot read the rest of "${text}" (near "${scanner.text.slice(scanner.pos, scanner.pos + 12)}")`,
        'Arrows look like A --> B, A -->|label| B, A -.-> B, A ==> B, A --- B',
      );
    }
    i++;
  }

  if (groupStack.length > 0) {
    const g = groups.find((x) => x.id === groupStack[groupStack.length - 1]);
    diags.error(ChartErrorCode.UNCLOSED_BLOCK, g?.line ?? 1, `subgraph "${g?.label ?? ''}" is missing "end"`, 'Close every subgraph with a line containing only: end');
  }

  resolveLooks(nodes.values(), classLooks, nodeLooks, diags);

  return { kind: 'flow', direction, nodes: [...nodes.values()], edges, groups, classDefs, scenarios, config };
}
