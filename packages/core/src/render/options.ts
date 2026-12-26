/** What can be asked of a drawing. */
import type { Frame } from '../timeline/index.js';

/** Options for {@link renderSvg}. */
export interface RenderOptions {
  /** Unique id prefix (defaults to a hash of the diagram). Needed when several diagrams share a page. */
  id?: string;
  /** Overrides the diagram's theme. */
  theme?: 'auto' | 'light' | 'dark';
  /** Draw state at this frame (static snapshot). */
  frame?: Frame;
  /** Paint a background rect. `look: neon` always paints its own. @default true */
  background?: boolean;
  /**
   * Pad the picture evenly to this width-to-height ratio, background included:
   * a number such as `16 / 9`, or text such as `"16:9"`. Nothing is stretched or cropped.
   */
  aspect?: number | string;
  /** Include the <style> block. Disable when the host page already has it. @default true */
  includeStyle?: boolean;
  /** Ambient edge flow animation (CSS). Defaults to diagram config when there is no scenario. */
  ambient?: boolean;
  /** Extra markup injected before </svg> (used by the animated exporter). */
  extra?: string;
  /** Injection points used by the animated exporter. */
  hooks?: RenderHooks;
}

/** Markup injection points inside structural elements. */
export interface RenderHooks {
  /** Inserted between a node's shape and its label. */
  node?: (id: string) => string;
  /** Appended inside an edge group. */
  edge?: (id: string) => string;
  /** Children appended to a message group, and attributes for its path. `past`: animations that swap the path for its grey copy. */
  message?: (index: number) => { inner?: string; pathAttrs?: string; pathChildren?: string; past?: [string, string] };
  /** Appended inside a revealable element (sequence note/frame). */
  reveal?: (id: string) => string;
  /** Inserted after an array cell rect. */
  cell?: (index: number) => string;
  /** `look: neon`: children of one glow element of a node. */
  glow?: (id: string, channel: string) => string;
  /** `look: neon`: children of an edge's glow element. */
  lit?: (id: string) => string;
}
