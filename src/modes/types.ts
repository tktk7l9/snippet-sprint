// Shared contracts for a game mode. main.ts owns the shared services (renderer,
// effects, audio, stats, results) and drives the active mode.

import type { AudioEngine } from "../audio/audio.js";
import type { Category, Difficulty, Language, Snippet } from "../engine/content/types.js";
import type { WeakChar } from "../engine/practice.js";
import type { Rank } from "../engine/scoring.js";
import type { Focus } from "../engine/select.js";
import type { StatsSnapshot } from "../engine/stats.js";
import type { EffectsLayer } from "../render/effects.js";
import type { RenderContext } from "../render/renderer.js";
import type { StageSignals } from "../render/stage.js";

export type ModeId = "sprint";

export interface PlayConfig {
  languages: Language[];
  difficulty: Difficulty | "mixed";
  category: Category | "all";
  focus: Focus;
}

export interface ModeServices {
  ctx: RenderContext;
  effects: EffectsLayer;
  audio: AudioEngine;
  /** Record a keystroke into the shared stats; returns the resulting combo. */
  record(correct: boolean, expected: string): number;
  /** Backspace removed a correct character: take it out of the stats again. */
  takeBack(): void;
  /** Current shared stats snapshot. */
  stats(now: number): StatsSnapshot;
  /** What earlier runs say about the player, for the "new" and "weak" focus. */
  practice(): { weak: readonly WeakChar[]; cleared: ReadonlySet<string> };
  /** End the run and show results. `score` is the headline metric; `snippet` gives the results screen its context. */
  finish(opts: { score: number; rank: Rank; recordKey: string; snippet: Snippet }): void;
  toast(text: string): void;
}

export interface GameMode {
  readonly id: ModeId;
  /** Start a run. `replay` reloads the current snippet instead of picking a new one. */
  begin(config: PlayConfig, replay?: boolean): void;
  inputChar(ch: string): void;
  backspace(): void;
  /** Advance simulation + per-frame HUD/3D. Called only while playing. */
  update(dt: number, now: number): void;
  /** Signals for the shared background stage. Called every frame. */
  signals(): StageSignals;
  /** Cleanup: hide the view and remove any 3D objects. */
  end(): void;
}
