// Remembers the last start-screen selection so a returning player does not
// have to pick the same languages again (SHIG 42, 12). Stored values are
// validated field by field; anything unknown falls back to the default.

import {
  CATEGORY_ORDER,
  DIFFICULTY_ORDER,
  LANGUAGE_ORDER,
  type Category,
  type Difficulty,
  type Language,
} from "./content/types.js";
import type { RecordStore } from "./records.js";
import { FOCUS_ORDER, type Focus } from "./select.js";

export interface Prefs {
  languages: Language[];
  category: Category | "all";
  difficulty: Difficulty | "mixed";
  focus: Focus;
}

const KEY = "snippet-sprint:prefs:v1";

export const DEFAULT_PREFS: Readonly<Prefs> = Object.freeze({
  languages: ["ts"] as Language[],
  category: "all",
  difficulty: "mixed",
  focus: "any",
});

function defaults(): Prefs {
  return { ...DEFAULT_PREFS, languages: [...DEFAULT_PREFS.languages] };
}

export function loadPrefs(store: RecordStore): Prefs {
  const out = defaults();
  let parsed: unknown;
  try {
    parsed = JSON.parse(store.getItem(KEY) ?? "null");
  } catch {
    return out;
  }
  if (!parsed || typeof parsed !== "object") return out;
  const raw = parsed as Record<string, unknown>;

  if (Array.isArray(raw.languages)) {
    const langs = [
      ...new Set(raw.languages.filter((l): l is Language => LANGUAGE_ORDER.includes(l as Language))),
    ];
    if (langs.length > 0) out.languages = langs;
  }
  if (CATEGORY_ORDER.includes(raw.category as Category)) out.category = raw.category as Category;
  if (DIFFICULTY_ORDER.includes(raw.difficulty as Difficulty)) {
    out.difficulty = raw.difficulty as Difficulty;
  }
  if (FOCUS_ORDER.includes(raw.focus as Focus)) out.focus = raw.focus as Focus;
  return out;
}

export function savePrefs(store: RecordStore, prefs: Prefs): void {
  store.setItem(KEY, JSON.stringify(prefs));
}

const MUTED_KEY = "snippet-sprint:muted:v1";

/** Whether the player muted the effects last time (SHIG 42, 12). Defaults to sound on. */
export function loadMuted(store: RecordStore): boolean {
  return store.getItem(MUTED_KEY) === "1";
}

export function saveMuted(store: RecordStore, muted: boolean): void {
  store.setItem(MUTED_KEY, muted ? "1" : "0");
}
