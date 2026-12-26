/** What can be asked of a player, and what it gives back. */
import type { Diagnostic } from '../errors.js';
import type { Diagram } from '../model.js';
import type { Layout } from '../layout/types.js';
import { type Frame, type Timeline } from '../timeline/index.js';

/** Named parts of the player, for `classNames` and `styles`. */
export type PlayerSlot =
  | 'root'
  | 'header'
  | 'title'
  | 'stage'
  | 'caption'
  | 'controls'
  | 'button'
  | 'play'
  | 'progress'
  | 'speed'
  | 'scenarios'
  | 'toggle';

/** Options for {@link createPlayer}. */
export interface PlayerOptions {
  theme?: 'auto' | 'light' | 'dark';
  /** Start playing when visible. Defaults to the diagram's `autoplay` (off under prefers-reduced-motion). */
  autoplay?: boolean;
  loop?: boolean;
  /**
   * Show the controller (play, steps, timeline, speed). Defaults to the diagram's `controls`. Only shown
   * when there is something to play. When the header toggle is on, readers can still open and close it.
   */
  controls?: boolean;
  /** Show the Controls switch in the header so readers can show or hide the controller. @default true */
  controlsToggle?: boolean;
  /** Where the controller sits. @default 'bottom' */
  controlsPosition?: 'top' | 'bottom';
  /** Show the header (title, step counter, scenarios, Controls switch). @default true */
  header?: boolean;
  /** Header title. Defaults to the diagram's `title`. */
  title?: string;
  /** `card` frames the player; `plain` drops the frame to sit inside your own container. @default 'card' */
  layout?: 'card' | 'plain';
  /** Extra class names per part. */
  classNames?: Partial<Record<PlayerSlot, string>>;
  /** Inline CSS text per part, e.g. `{ stage: 'padding: 24px' }`. */
  styles?: Partial<Record<PlayerSlot, string>>;
  /** Runtime speed multiplier on top of the diagram's `speed`. @default 1 */
  speed?: number;
  scenario?: number;
  /** Render parse errors inside the player. @default true */
  showErrors?: boolean;
  /** Pause while scrolled off-screen. @default true */
  pauseOffscreen?: boolean;
  /**
   * When the diagram is wider than the stage (phones), scroll the stage to keep the moving part in view.
   * Pauses for a moment whenever the reader swipes the diagram themselves. @default true
   */
  follow?: boolean;
}

/** Events emitted by a player. */
export interface PlayerEvents {
  frame: (frame: Frame) => void;
  state: (state: { playing: boolean; time: number; duration: number; scenario: number }) => void;
  error: (diagnostics: Diagnostic[]) => void;
  /** The controller was shown or hidden (by the reader or by `setControlsVisible`). */
  controls: (visible: boolean) => void;
}

/** Imperative handle returned by {@link createPlayer}. */
export interface Player {
  readonly diagram: Diagram;
  readonly layout: Layout;
  readonly diagnostics: Diagnostic[];
  readonly timeline: Timeline;
  readonly scenarios: string[];
  readonly playing: boolean;
  readonly time: number;
  readonly scenario: number;
  /** Whether the controller is currently shown. */
  readonly controlsVisible: boolean;
  play(): void;
  pause(): void;
  toggle(): void;
  /** Jump to a time in ms. */
  seek(ms: number): void;
  /** Move to the end of the next (+1) or previous (-1) step and pause. */
  step(delta: 1 | -1): void;
  restart(): void;
  setScenario(index: number): void;
  setSpeed(multiplier: number): void;
  /** Show or hide the controller. */
  setControlsVisible(visible: boolean): void;
  /** Re-parse and re-render from new source (keeps scenario/time when possible). */
  setSource(source: string): void;
  /** Static SVG of the current frame, or an animated SVG. */
  toSvg(animated?: boolean): string;
  on<K extends keyof PlayerEvents>(event: K, listener: PlayerEvents[K]): () => void;
  destroy(): void;
}
