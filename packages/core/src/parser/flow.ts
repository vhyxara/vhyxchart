import { ChartErrorCode } from '../errors.js';
import type { ClassDefs, DiagramConfig, Direction, FlowDiagram, FlowEdge, FlowGroup, FlowNode, NodeShape, Scenario } from '../model.js';
import { Diagnostics, normaliseLabel, splitIds, unquote, type SourceLine } from './common.js';
import { parseStepBlock } from './steps.js';
import { inOrder, trimmed, type DeclarationPosition, type FlowPositions, type Range, type StatementKind, type StepBlockPosition } from './positions.js';
import { type NodeRef, type EdgeOp, Scanner } from './scanner.js';
import { splitStyleParts, parseStyleList, type LookDecls, readLook, resolveLooks } from './styles.js';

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
