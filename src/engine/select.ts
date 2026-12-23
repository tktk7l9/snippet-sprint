// Snippet selection. Filters are "soft": each filter narrows the pool but never
// empties it (it falls back to the wider set), so a play session is always served.
// The pool is whatever the caller has loaded (see content/index.ts).

import type { Category, Difficulty, Language, Snippet } from "./content/types.js";
import { typedText, type WeakChar } from "./practice.js";

/** What to draw first: anything, snippets not cleared yet, or ones full of the player's weak characters. */
export type Focus = "any" | "new" | "weak";
export const FOCUS_ORDER: readonly Focus[] = ["any", "new", "weak"];

export interface SelectOptions {
  /** Languages to draw from. Empty falls back to all. */
  readonly languages: Language[];
  readonly difficulty: Difficulty | "mixed";
  readonly category: Category | "all";
  readonly focus: Focus;
  /** Used by the "weak" focus. */
  readonly weak: readonly WeakChar[];
  /** Ids of the snippets cleared so far, used by the "new" focus. */
  readonly cleared: ReadonlySet<string>;
  /** Avoid returning this id when alternatives exist. */
  readonly excludeId?: string;
  /** Replay this exact snippet (RETRY). Ignored if the id is not in the pool. */
  readonly replayId?: string;
  /** Injectable RNG for deterministic tests. Defaults to Math.random. */
  readonly rng?: () => number;
}

/** The share of the best matches that a "weak" round is drawn from, so that practice does not repeat itself. */
const WEAK_SHARE = 0.2;
const WEAK_MIN = 3;

/** How much of the typing goes to weak characters, with the worst ones counting more. */
function weakDensity(snippet: Snippet, weak: readonly WeakChar[]): number {
  const rates = new Map(weak.map(({ char, rate }) => [char, rate]));
  const text = [...typedText(snippet.code)];
  return text.reduce((sum, char) => sum + (rates.get(char) ?? 0), 0) / text.length;
}

function narrowToFocus(candidates: Snippet[], { focus, weak, cleared }: SelectOptions): Snippet[] {
  if (focus === "new") return candidates.filter((s) => !cleared.has(s.id));
  if (focus === "any") return candidates;
  const ranked = candidates
    .map((snippet) => ({ snippet, density: weakDensity(snippet, weak) }))
    .filter(({ density }) => density > 0)
    .sort((a, b) => b.density - a.density);
  return ranked.slice(0, Math.max(WEAK_MIN, Math.ceil(ranked.length * WEAK_SHARE))).map(({ snippet }) => snippet);
}

export function selectSnippet(opts: SelectOptions, pool: readonly Snippet[]): Snippet {
  if (pool.length === 0) throw new Error("selectSnippet: empty pool (load the languages first)");
  const rng = opts.rng ?? Math.random;

  if (opts.replayId) {
    const replay = pool.find((s) => s.id === opts.replayId);
    if (replay) return replay;
  }

  let candidates = pool.filter((s) => opts.languages.includes(s.language));
  if (candidates.length === 0) candidates = pool.slice();

  if (opts.difficulty !== "mixed") {
    const byDiff = candidates.filter((s) => s.difficulty === opts.difficulty);
    if (byDiff.length > 0) candidates = byDiff;
  }

  if (opts.category !== "all") {
    const byCat = candidates.filter((s) => s.category === opts.category);
    if (byCat.length > 0) candidates = byCat;
  }

  if (opts.excludeId && candidates.length > 1) {
    const withoutLast = candidates.filter((s) => s.id !== opts.excludeId);
    if (withoutLast.length > 0) candidates = withoutLast;
  }

  const focused = narrowToFocus(candidates, opts);
  if (focused.length > 0) candidates = focused;

  const i = Math.floor(rng() * candidates.length);
  return candidates[i] ?? candidates[0];
}
