/**
 * Size and inner arrangement of a box drawn with look settings, or with
 * `look: neon`. Layout uses the size; the renderer uses the positions.
 * All coordinates are relative to the centre of the box.
 */
import type { FlowNode, NodeSizeName } from '../model.js';
import { measure } from './text.js';

export interface LookBox {
  width: number;
  height: number;
  lines: string[];
  size: NodeSizeName;
  fontSize: number;
  lineHeight: number;
  /** Centre of the text block; `anchor` says what `x` refers to. */
  text: { x: number; y: number; anchor: 'start' | 'middle' };
  /** Top-left corner and side of the icon. */
  icon?: { x: number; y: number; size: number };
  /** Centre and side of the corner tile. */
  badge?: { x: number; y: number; size: number };
  /** Name plate behind the label (top-left corner). */
  plate?: { x: number; y: number; width: number; height: number };
}

interface Spec {
  minWidth: number;
  minHeight: number;
  icon: number;
  font: number;
  line: number;
  maxLabel: number;
  badge: number;
}

/** `look: neon` sizes, in the units of a 1672 wide drawing. */
export const NEON_SIZES: Readonly<Record<NodeSizeName, Spec>> = {
  main: { minWidth: 456, minHeight: 432, icon: 180, font: 40, line: 52, maxLabel: 420, badge: 90 },
  normal: { minWidth: 220, minHeight: 216, icon: 104, font: 33, line: 43, maxLabel: 280, badge: 54 },
  small: { minWidth: 230, minHeight: 90, icon: 48, font: 26, line: 34, maxLabel: 320, badge: 32 },
};

/** Sizes of the standard drawing, which uses 14px text. */
export const CLASSIC_SIZES: Readonly<Record<NodeSizeName, Spec>> = {
  main: { minWidth: 160, minHeight: 104, icon: 40, font: 18, line: 24, maxLabel: 240, badge: 24 },
  normal: { minWidth: 96, minHeight: 38, icon: 28, font: 14, line: 19, maxLabel: 180, badge: 18 },
  small: { minWidth: 64, minHeight: 30, icon: 16, font: 12, line: 16, maxLabel: 170, badge: 14 },
};

function textSize(node: FlowNode, spec: Spec): { lines: string[]; width: number } {
  const box = measure(node.label, spec.font, spec.maxLabel);
  // The widest capitals run past the metric table in a medium weight.
  const wide = Math.max(0, ...box.lines.map((l) => l.replace(/[^MW@]/g, '').length));
  return { lines: box.lines, width: Math.ceil(box.width + wide * spec.font * 0.14) };
}

function neonBox(node: FlowNode, size: NodeSizeName, atLeast: number, flat: boolean): LookBox {
  const spec = NEON_SIZES[size];
  const look = node.look;
  const { lines, width: textW } = textSize(node, spec);
  const extra = Math.max(0, lines.length - 1) * spec.line;
  const base = { lines, size, fontSize: spec.font, lineHeight: spec.line };
  const badge = (w: number, h: number, dx: number, dy: number): Pick<LookBox, 'badge'> =>
    look?.badge ? { badge: { x: w / 2 - dx, y: h / 2 - dy, size: spec.badge } } : {};

  if (size === 'small') {
    const left = look?.icon ? 86 : 22;
    const width = Math.max(spec.minWidth, atLeast, left + textW + 6 + (look?.badge ? spec.badge : 0));
    const height = Math.max(spec.minHeight, lines.length * spec.line + 34);
    return {
      ...base,
      width,
      height,
      text: look?.icon ? { x: -width / 2 + left, y: 0, anchor: 'start' } : { x: 0, y: 0, anchor: 'middle' },
      ...(look?.icon ? { icon: { x: -width / 2 + 22, y: -spec.icon / 2, size: spec.icon } } : {}),
      ...badge(width, height, 6, 6),
    };
  }

  // Where the diagram runs down, a large box is flat: the icon beside the name.
  if (flat) {
    const main = size === 'main';
    const icon = main ? 92 : 60;
    const left = look?.icon ? icon + 52 : 28;
    const width = Math.max(main ? spec.minWidth : 300, atLeast, left + textW + 28 + (look?.badge ? spec.badge : 0));
    const height = Math.max(main ? 120 : 108, lines.length * spec.line + 36);
    return {
      ...base,
      width,
      height,
      text: look?.icon ? { x: -width / 2 + left, y: 0, anchor: 'start' } : { x: 0, y: 0, anchor: 'middle' },
      ...(look?.icon ? { icon: { x: -width / 2 + 26, y: -icon / 2, size: icon } } : {}),
      ...badge(width, height, 6, 6),
    };
  }

  if (size === 'main') {
    const plateW = Math.max(287, textW + 44);
    const plateH = lines.length * spec.line + 30;
    const width = Math.max(spec.minWidth, plateW + (look?.badge ? 168 : 60));
    const height = spec.minHeight + extra;
    const textY = look?.icon ? 97 : 0;
    return {
      ...base,
      width,
      height,
      text: { x: 0, y: textY, anchor: 'middle' },
      ...(look?.icon ? { icon: { x: -spec.icon / 2, y: -34 - extra / 2 - spec.icon / 2, size: spec.icon } } : {}),
      ...(lines.length > 0 ? { plate: { x: -plateW / 2, y: textY - plateH / 2, width: plateW, height: plateH } } : {}),
      ...badge(width, height, 36, 54),
    };
  }

  const width = Math.max(spec.minWidth, textW + (look?.badge ? 106 : 44));
  const height = Math.max(spec.minHeight + (look?.icon ? extra : 0), lines.length * spec.line + 60);
  return {
    ...base,
    width,
    height,
    text: { x: 0, y: look?.icon ? 56 : 0, anchor: 'middle' },
    ...(look?.icon ? { icon: { x: -spec.icon / 2, y: -24 - extra / 2 - spec.icon / 2, size: spec.icon } } : {}),
    ...badge(width, height, 20, 24),
  };
}

function classicBox(node: FlowNode, size: NodeSizeName): LookBox {
  const spec = CLASSIC_SIZES[size];
  const look = node.look;
  const { lines, width: textW } = textSize(node, spec);
  const textH = lines.length * spec.line;
  const padX = 14;
  const padY = size === 'small' ? 6 : 10;
  const badgeRoom = look?.badge ? spec.badge : 0;
  const base = { lines, size, fontSize: spec.font, lineHeight: spec.line };
  const badge = (w: number, h: number): Pick<LookBox, 'badge'> =>
    look?.badge ? { badge: { x: w / 2 - 3, y: h / 2 - 3, size: spec.badge } } : {};

  if (size === 'small' && look?.icon) {
    const left = 10 + spec.icon + 8;
    const width = Math.ceil(Math.max(spec.minWidth, left + textW + 10 + badgeRoom));
    const height = Math.max(spec.minHeight, textH + padY * 2, spec.icon + padY * 2);
    return { ...base, width, height, text: { x: -width / 2 + left, y: 0, anchor: 'start' }, icon: { x: -width / 2 + 10, y: -spec.icon / 2, size: spec.icon }, ...badge(width, height) };
  }
  const width = Math.ceil(Math.max(spec.minWidth, textW + padX * 2 + badgeRoom, (look?.icon ? spec.icon : 0) + padX * 2));
  const gap = 6;
  const content = textH + (look?.icon ? spec.icon + gap : 0);
  const height = Math.ceil(Math.max(spec.minHeight, content + padY * 2));
  return {
    ...base,
    width,
    height,
    text: { x: 0, y: look?.icon ? content / 2 - textH / 2 : 0, anchor: 'middle' },
    ...(look?.icon ? { icon: { x: -spec.icon / 2, y: -content / 2, size: spec.icon } } : {}),
    ...badge(width, height),
  };
}

/** Whether a shape is a plain box that this module arranges itself. */
export function isBoxShape(shape: FlowNode['shape']): boolean {
  return shape === 'rect' || shape === 'round';
}

/**
 * The box of a rectangle or rounded node. Other shapes keep their standard
 * outline; see `nodeSize` and the neon layout. `atLeast` widens a small neon
 * box to match the others of its rank.
 */
export function lookBox(node: FlowNode, neon: boolean, atLeast = 0, flat = false): LookBox {
  const size = node.look?.size ?? 'normal';
  return neon ? neonBox(node, size, atLeast, flat) : classicBox(node, size);
}
