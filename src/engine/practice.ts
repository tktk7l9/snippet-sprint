// What the finished runs say about the player over time: which characters keep
// going wrong, and how speed and accuracy develop. A single result screen shows
// only its own run; this is what "practise my weak characters" draws from.
// The store is injected, as in records.ts.

import type { RecordStore } from "./records.js";

export interface FinishedRun {
  /** The text that was typed. */
  readonly code: string;
  /** Mistakes by the character that was expected (StatsTracker.missByChar). */
  readonly misses: ReadonlyMap<string, number>;
  readonly wpm: number;
  readonly accuracy: number;
}

export interface WeakChar {
  readonly char: string;
  /** Share of the recent attempts at this character that went wrong, 0..1. */
  readonly rate: number;
}

interface CharStats {
  hits: number;
  misses: number;
}

interface RunSummary {
  readonly wpm: number;
  readonly accuracy: number;
}

const CHARS_KEY = "snippet-sprint:chars:v1";
const RUNS_KEY = "snippet-sprint:runs:v1";

/** Only about this many recent hits per character count, so an old weakness fades once it is gone. */
const WINDOW = 60;
/** One slip is an accident; a character counts as weak from the second miss on. */
const MIN_MISSES = 2;
const MIN_RATE = 0.05;
const WEAK_LIMIT = 5;

/** Runs behind one average; twice as many are kept to compare with the ones before. */
const AVERAGE_OF = 10;

const isCount = (value: unknown): value is number => Number.isFinite(value) && (value as number) >= 0;

function parse(raw: string | null): unknown {
  try {
    return JSON.parse(raw ?? "null");
  } catch {
    return null;
  }
}

// Stored JSON is user-editable, so entries of another shape are dropped.
function loadChars(store: RecordStore): Map<string, CharStats> {
  const parsed = parse(store.getItem(CHARS_KEY));
  if (!Array.isArray(parsed)) return new Map();
  return new Map(
    parsed.flatMap((entry: unknown): Array<[string, CharStats]> => {
      if (!Array.isArray(entry)) return [];
      const [char, hits, misses] = entry as unknown[];
      if (typeof char !== "string" || !isCount(hits) || !isCount(misses)) return [];
      return [[char, { hits, misses }]];
    }),
  );
}

function loadRuns(store: RecordStore): RunSummary[] {
  const parsed = parse(store.getItem(RUNS_KEY));
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap((entry: unknown) => {
    const run = entry as Partial<RunSummary> | null;
    return isCount(run?.wpm) && isCount(run.accuracy) ? [{ wpm: run.wpm, accuracy: run.accuracy }] : [];
  });
}

/** The characters the player has to type: indentation after a line break is filled in by the game. */
export function typedText(code: string): string {
  return code.replace(/\n[ \t]+/g, "\n");
}

/** Add a finished run to the character statistics and the run history. */
export function saveRun(store: RecordStore, run: FinishedRun): void {
  const hits = new Map<string, number>();
  for (const char of typedText(run.code)) hits.set(char, (hits.get(char) ?? 0) + 1);

  const chars = loadChars(store);
  for (const [char, added] of hits) {
    const old = chars.get(char) ?? { hits: 0, misses: 0 };
    // Shrink the past so that past and present together stay within the window.
    const keep = old.hits === 0 ? 0 : Math.min(1, Math.max(0, WINDOW - added) / old.hits);
    chars.set(char, {
      hits: old.hits * keep + added,
      misses: old.misses * keep + (run.misses.get(char) ?? 0),
    });
  }
  const rounded = (value: number): number => Math.round(value * 100) / 100;
  store.setItem(
    CHARS_KEY,
    JSON.stringify([...chars].map(([char, s]) => [char, rounded(s.hits), rounded(s.misses)])),
  );

  const runs = [...loadRuns(store), { wpm: run.wpm, accuracy: run.accuracy }];
  store.setItem(RUNS_KEY, JSON.stringify(runs.slice(-2 * AVERAGE_OF)));
}

/**
 * The characters that go wrong most often, worst first. Spaces and line breaks
 * are left out: every snippet is full of them, so they cannot steer the choice.
 */
export function weakChars(store: RecordStore): WeakChar[] {
  return [...loadChars(store)]
    .map(([char, { hits, misses }]) => ({ char, misses, rate: misses / Math.max(1, hits + misses) }))
    .filter(({ char, misses, rate }) => char.trim() !== "" && misses >= MIN_MISSES && rate >= MIN_RATE)
    .sort((a, b) => b.rate - a.rate || a.char.localeCompare(b.char))
    .slice(0, WEAK_LIMIT)
    .map(({ char, rate }) => ({ char, rate }));
}

function average(runs: readonly RunSummary[], key: keyof RunSummary): number {
  return runs.reduce((sum, run) => sum + run[key], 0) / runs.length;
}

/** One line on how far the player has come. Empty before the first clear. */
export function progressLine(store: RecordStore, cleared: number): string {
  if (cleared === 0) return "";
  const parts = [`クリア ${cleared}問`];
  const runs = loadRuns(store);
  const recent = runs.slice(-AVERAGE_OF);
  if (recent.length > 0) {
    const wpm = Math.round(average(recent, "wpm"));
    const label = recent.length === 1 ? "前回" : `直近${recent.length}回の平均`;
    parts.push(`${label} WPM ${wpm}・正確率 ${Math.round(average(recent, "accuracy") * 100)}%`);
    if (runs.length >= 2 * AVERAGE_OF) {
      const change = wpm - Math.round(average(runs.slice(-2 * AVERAGE_OF, -AVERAGE_OF), "wpm"));
      parts.push(`その前の${AVERAGE_OF}回より WPM ${change < 0 ? "−" : "+"}${Math.abs(change)}`);
    }
  }
  return parts.join(" · ");
}
