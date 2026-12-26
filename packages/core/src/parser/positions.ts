/**
 * Where each part of a flowchart is written. Every range is a pair of character
 * offsets into the text exactly as it was given: line endings, indentation,
 * comments and `;` are all counted. `source.slice(start, end)` is the piece.
 */

/** Characters `start` (included) to `end` (excluded) of the source. */
export interface Range {
  start: number;
  end: number;
}

/** What a structure statement is. Scenario step lines are listed under their scenario. */
export type StatementKind =
  | 'header'
  | 'nodes'
  | 'group-start'
  | 'group-end'
  | 'direction'
  | 'classDef'
  | 'class'
  | 'style'
  | 'state'
  | 'scenario'
  /** `click`, `linkStyle`, `title` and the like. */
  | 'other'
  | 'unknown';

/** One statement: a line, or one `;`-separated part of a line, without its comment. */
export interface StatementPosition {
  kind: StatementKind;
  range: Range;
  /** 1-based source line. */
  line: number;
  /** How many groups are open around it. */
  depth: number;
}

/** One place where a node is written. */
export interface NodeMention {
  /** Node id as in the model. */
  node: string;
  /** Index into `statements`. */
  statement: number;
  /** Id, shape and classes together. */
  range: Range;
  /** The id as written. */
  id: Range;
  /** Brackets and what is inside them. */
  shape?: Range;
  /** The label as written, quotes included. */
  label?: Range;
  /** The `:::class` suffixes. */
  classes?: Range;
}

/** Where one arrow of the model is written. `arrows[i]` belongs to `diagram.edges[i]`. */
export interface ArrowPosition {
  statement: number;
  /** Index into `mentions`. */
  from: number;
  to: number;
  /** The operator. For `-- text -->` it covers the text too; for `-->|text|` it does not. */
  operator: Range;
  /** The label text as written, without the surrounding `|` or `:`. */
  label?: Range;
  labelForm?: 'pipe' | 'inline' | 'colon';
}

/** `groups[i]` belongs to `diagram.groups[i]`. */
export interface GroupPosition {
  /** Indexes into `statements`. */
  statement: number;
  endStatement?: number;
  start: Range;
  end?: Range;
  id?: Range;
  label?: Range;
}

/** One `key:value` of a `classDef` or `style` line. */
export interface DeclarationPosition {
  range: Range;
  key: Range;
  value: Range;
}

/** A `classDef`, `class` or `style` line. */
export interface LookPosition {
  kind: 'classDef' | 'class' | 'style';
  statement: number;
  range: Range;
  /** Class names for `classDef`; node or group ids for `class` and `style`. */
  targets: Range[];
  /** The class being given, on a `class` line. */
  className?: Range;
  declarations: DeclarationPosition[];
}

/** One `a -> b -> c : label` clause of a travel line. */
export interface TravelClause {
  range: Range;
  /** The ids of each hop; `a -> b & c` has two hops, the second with two ids. */
  hops: Array<{ range: Range; ids: Range[] }>;
  /** `arrows[i]` stands between `hops[i]` and `hops[i + 1]`. */
  arrows: Range[];
  /** The label as written, without the `:`. */
  label?: Range;
}

/** One entry of a scenario: a step line, or a `together` … `end` block. */
export type StepItem =
  | { kind: 'step'; range: Range; line: number; clauses?: TravelClause[] }
  | { kind: 'block'; range: Range; line: number; body: StepBlockPosition };

export interface StepBlockPosition {
  /** In order. `items[i]` produced the next `count[i]` steps of the model. */
  items: StepItem[];
  count: number[];
  /** The `end` that closes it, if written. */
  end?: Range;
}

/** `scenarios[i]` belongs to `diagram.scenarios[i]`. */
export interface ScenarioPosition {
  statement: number;
  header: Range;
  name?: Range;
  body: StepBlockPosition;
}

/** The `---` settings block. */
export interface SettingsPosition {
  range: Range;
  entries: Array<{ range: Range; key: Range; value: Range }>;
}

export interface FlowPositions {
  settings?: SettingsPosition;
  statements: StatementPosition[];
  mentions: NodeMention[];
  arrows: ArrowPosition[];
  groups: GroupPosition[];
  looks: LookPosition[];
  scenarios: ScenarioPosition[];
}

export function emptyPositions(): FlowPositions {
  return { statements: [], mentions: [], arrows: [], groups: [], looks: [], scenarios: [] };
}

/** The part of `text` from `start` to `end` without surrounding spaces, shifted by `base`. */
export function trimmed(text: string, base: number, start: number, end: number): Range {
  const part = text.slice(start, end);
  const lead = part.length - part.trimStart().length;
  return { start: base + start + lead, end: base + start + lead + part.trim().length };
}

/** Ranges of `parts`, which appear in this order in `text` from `from` on. */
export function inOrder(text: string, base: number, from: number, parts: readonly string[]): Range[] {
  let at = from;
  return parts.map((part) => {
    const start = text.indexOf(part, at);
    at = start + part.length;
    return { start: base + start, end: base + at };
  });
}
