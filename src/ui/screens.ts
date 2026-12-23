// Overlay screens: start (language/category/difficulty picker), results
// (rank + stats + mistake analysis), pause and help.

import {
  CATEGORY_LABELS,
  DIFFICULTY_LABELS,
  LANGUAGE_LABELS,
  type Category,
  type Difficulty,
  type Language,
  type Snippet,
} from "../engine/content/types.js";
import type { Rank } from "../engine/scoring.js";
import { bestLine, goalLine } from "../engine/resultText.js";
import { progressLine, weakChars } from "../engine/practice.js";
import { loadBests, type BestRecord } from "../engine/records.js";
import type { Focus } from "../engine/select.js";
import type { MissEntry } from "../engine/stats.js";
import type { PlayConfig } from "../modes/types.js";
import { isStrayKeyActivation } from "../engine/activation.js";
import { loadPrefs, savePrefs } from "../engine/prefs.js";
import { safeStore } from "../storage.js";
import { byId } from "./dom.js";
import { shakeEl } from "./feedback.js";

export type { PlayConfig };

export interface ResultData {
  rank: Rank;
  wpm: number;
  accuracy: number;
  score: number;
  maxCombo: number;
  misses: MissEntry[];
  best: BestRecord | null;
  improved: boolean;
  /** The record this run was measured against (null on a first clear). */
  previous: BestRecord | null;
  /** What was typed, so the results screen has context (SHIG 24, 59). */
  snippet: Snippet;
}

/**
 * Filter feasibility, injected lazily so the snippet data stays out of the
 * initial bundle. Snippets load per language, so the answer is `null` while a
 * chosen language is still on its way; `ensure` resolves once it is in.
 */
export interface Availability {
  categories(languages: readonly Language[]): Set<Category> | null;
  difficulties(languages: readonly Language[], category: Category | "all"): Set<Difficulty> | null;
  /** Load these languages' snippets; resolves to whether they are now in memory (never rejects). */
  ensure(languages: readonly Language[]): Promise<boolean>;
}

export interface ScreenHandlers {
  onStart(config: PlayConfig): void;
  onRetry(): void;
  onNext(): void;
  onMenu(): void;
  /** Reload the page after a chunk failed to load (a failed module fetch sticks until then). */
  onReload(): void;
}

const RANK_COLOR: Record<Rank, string> = {
  S: "#ffd86b",
  A: "#5cf2ff",
  B: "#c77dff",
  C: "#ffb86b",
  D: "#7f86a3",
};

function charLabel(ch: string): string {
  if (ch === " ") return "␣";
  if (ch === "\n") return "↵";
  if (ch === "\t") return "⇥";
  return ch;
}

/** The characters as the player should read them, e.g. "{  ;  ↵". */
function charList(chars: readonly { char: string }[]): string {
  return chars.map(({ char }) => charLabel(char)).join("  ");
}

function pills(containerId: string): HTMLButtonElement[] {
  return [...byId(containerId).querySelectorAll<HTMLButtonElement>(".pill")];
}

function setPressed(btn: HTMLButtonElement, on: boolean): void {
  btn.classList.toggle("active", on);
  btn.setAttribute("aria-pressed", String(on));
}

export class Screens {
  private readonly startEl = byId("start-screen");
  private readonly resultsEl = byId("results");
  private readonly pauseEl = byId("pause-overlay");
  private readonly helpEl = byId("help-overlay");

  private readonly startBtn = byId<HTMLButtonElement>("start-btn");
  private readonly startError = byId("start-error");
  private readonly startReload = byId<HTMLButtonElement>("start-reload");
  private readonly langBtns = pills("lang-pills");
  private readonly catBtns = pills("cat-pills");
  private readonly diffBtns = pills("diff-pills");
  private readonly focusBtns = pills("focus-pills");

  private readonly selectedLangs: Set<Language>;
  private difficulty: Difficulty | "mixed";
  private category: Category | "all";
  private focus: Focus;
  private availability: Availability | null = null;
  private resultsShownAt = 0;

  constructor(handlers: ScreenHandlers) {
    // Restore the last selection so returning players start where they left off (SHIG 42).
    const prefs = loadPrefs(safeStore);
    this.selectedLangs = new Set(prefs.languages);
    this.category = prefs.category;
    this.difficulty = prefs.difficulty;
    this.focus = prefs.focus;

    // Pills are pre-rendered in the HTML (avoids layout shift); bind handlers.
    this.bindSingle(this.catBtns, (id) => (this.category = id as Category | "all"));
    this.bindSingle(this.diffBtns, (id) => (this.difficulty = id as Difficulty | "mixed"));
    this.bindSingle(this.focusBtns, (id) => (this.focus = id as Focus));
    this.bindLangs();
    this.syncPills();

    this.startBtn.addEventListener("click", () => this.start(handlers));
    // The hint promises "Enter to start"; keep that true after a click on the
    // background has moved focus off START (SHIG 22, 47).
    window.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (!this.startEl.classList.contains("show") || this.isHelpOpen()) return;
      const focused = document.activeElement;
      if (focused && focused !== document.body) return;
      e.preventDefault();
      // The game's own keydown listener runs after this one; without this it
      // would see the same Enter as the first typed character once play starts.
      e.stopImmediatePropagation();
      this.start(handlers);
    });
    // Esc closes help outside a run; in-game Esc is owned by the keyboard handler (SHIG 60).
    window.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || !this.isHelpOpen()) return;
      if (!this.startEl.classList.contains("show")) return;
      e.preventDefault();
      this.hideHelp();
    });
    const resultAction = (id: string, run: () => void): void => {
      byId(id).addEventListener("click", (e) => {
        if (isStrayKeyActivation(e.detail, this.resultsShownAt, performance.now())) return;
        run();
      });
    };
    resultAction("btn-retry", () => handlers.onRetry());
    resultAction("btn-next", () => handlers.onNext());
    resultAction("btn-menu", () => handlers.onMenu());
    resultAction("btn-weak", () => {
      this.focus = "weak";
      savePrefs(safeStore, this.config());
      handlers.onStart(this.config());
    });
    byId("pause-menu").addEventListener("click", () => handlers.onMenu());
    byId("help-close").addEventListener("click", () => this.hideHelp());
    byId("start-help").addEventListener("click", () => this.showHelp());
    this.startReload.addEventListener("click", () => handlers.onReload());
  }

  private start(handlers: ScreenHandlers): void {
    this.startError.textContent = "";
    this.startReload.hidden = true;
    handlers.onStart(this.config());
  }

  /** Say that START was accepted while the game is still downloading (SHIG 65, 25). */
  setStarting(on: boolean): void {
    this.startBtn.textContent = on ? "読み込み中…" : "START";
    this.startBtn.setAttribute("aria-busy", String(on));
  }

  /**
   * A round could not start (e.g. offline before this language was ever
   * fetched): say why next to START and offer the way out, a reload, since a
   * module that failed to fetch stays failed until then (SHIG 55, 66, 60).
   */
  showStartError(message: string, opts: { reload?: boolean } = {}): void {
    this.startError.textContent = message;
    // Hide the reload button when reloading cannot fix the cause (SHIG 1).
    this.startReload.hidden = opts.reload === false;
  }

  config(): PlayConfig {
    return {
      languages: [...this.selectedLangs],
      difficulty: this.difficulty,
      category: this.category,
      focus: this.focus,
    };
  }

  /** Enable feasibility checks once the snippet data has loaded. */
  setAvailability(availability: Availability): void {
    this.availability = availability;
    this.syncPills();
  }

  // ---- visibility ----
  showStart(): void {
    this.hideAll();
    // Both lines follow from the runs so far, so they are due again after a round.
    byId("start-progress").textContent = progressLine(safeStore, Object.keys(loadBests(safeStore)).length);
    this.syncFocus();
    this.startEl.classList.add("show");
    // Enter starts right away for keyboard players (SHIG 22, 47).
    this.startBtn.focus({ preventScroll: true });
  }
  hideStart(): void {
    this.startEl.classList.remove("show");
  }
  showResults(data: ResultData): void {
    this.hideAll();
    this.populateResults(data);
    this.renderContext(data);
    this.renderWeakPractice();
    this.resultsEl.classList.add("show");
    this.resultsShownAt = performance.now();
    byId("btn-next").focus({ preventScroll: true });
  }
  hideResults(): void {
    this.resultsEl.classList.remove("show");
  }
  showPause(): void {
    this.pauseEl.classList.add("show");
    byId("pause-resume").focus({ preventScroll: true });
  }
  hidePause(): void {
    this.pauseEl.classList.remove("show");
  }
  isPaused(): boolean {
    return this.pauseEl.classList.contains("show");
  }
  showHelp(): void {
    this.helpEl.classList.add("show");
    // Keep Tab inside the help while it covers the start screen (SHIG 60).
    this.startEl.inert = true;
    // The overlay is aria-modal, so focus must move inside it; otherwise it stays
    // on the HELP button that assistive tech now treats as hidden. Enter/Esc then
    // closes it right away, so keyboard users are not stranded (SHIG 8, 33, 22, 94).
    byId("help-close").focus({ preventScroll: true });
  }
  hideHelp(): void {
    this.helpEl.classList.remove("show");
    this.startEl.inert = false;
    // Hand focus back to the main action when the start screen is underneath.
    if (this.startEl.classList.contains("show")) this.startBtn.focus({ preventScroll: true });
  }
  isHelpOpen(): boolean {
    return this.helpEl.classList.contains("show");
  }
  hideAll(): void {
    this.startEl.classList.remove("show");
    this.resultsEl.classList.remove("show");
    this.pauseEl.classList.remove("show");
    this.helpEl.classList.remove("show");
    this.startEl.inert = false;
  }

  // ---- start screen pills (bind to pre-rendered buttons) ----
  /** Single-select group: clicking activates one button and reports its data-id. */
  private bindSingle(btns: HTMLButtonElement[], onPick: (id: string) => void): void {
    for (const btn of btns) {
      btn.addEventListener("click", (e) => {
        onPick(btn.dataset.id ?? "");
        this.changed(e);
      });
    }
  }

  /** Multi-select languages: toggle, but keep at least one active. */
  private bindLangs(): void {
    for (const btn of this.langBtns) {
      const id = (btn.dataset.id ?? "") as Language;
      // Hovering or tabbing onto a pill is a strong hint it will be picked: fetch
      // its snippets now so the filters and START need no wait later.
      const prefetch = (): void => void this.availability?.ensure([id]);
      btn.addEventListener("pointerenter", prefetch);
      btn.addEventListener("focus", prefetch);
      btn.addEventListener("click", (e) => {
        if (this.selectedLangs.has(id)) {
          if (this.selectedLangs.size === 1) {
            // Show why nothing happened, right where the user tapped (SHIG 66).
            shakeEl(btn);
            this.refocusStart(e);
            return;
          }
          this.selectedLangs.delete(id);
        } else {
          this.selectedLangs.add(id);
        }
        this.changed(e);
      });
    }
  }

  private changed(e: MouseEvent): void {
    this.syncPills();
    savePrefs(safeStore, this.config());
    this.refocusStart(e);
  }

  /**
   * After a pointer pick, hand focus back to START so Enter plays; keyboard
   * users (detail === 0) keep their place in the tab order.
   */
  private refocusStart(e: MouseEvent): void {
    if (e.detail > 0) this.startBtn.focus({ preventScroll: true });
  }

  /**
   * Reflect the selection on every pill (class + aria-pressed, SHIG 96) and
   * disable filters that have no snippet for the chosen languages (SHIG 13, 32).
   * A selection that became impossible falls back to All / Mixed.
   */
  private syncPills(): void {
    const langs = [...this.selectedLangs];
    const avail = this.availability;
    const cats = avail?.categories(langs) ?? null;
    // Unknown while a language loads: leave every filter enabled rather than
    // flicker, and run again once the data is in (SHIG 90, 65).
    if (avail && !cats) {
      void avail.ensure(langs).then((ready) => {
        if (ready) this.syncPills();
      });
    }
    if (cats && this.category !== "all" && !cats.has(this.category)) this.category = "all";
    const diffs = cats ? avail!.difficulties(langs, this.category) : null;
    if (diffs && this.difficulty !== "mixed" && !diffs.has(this.difficulty)) this.difficulty = "mixed";

    for (const btn of this.langBtns) {
      setPressed(btn, this.selectedLangs.has(btn.dataset.id as Language));
    }
    for (const btn of this.catBtns) {
      const id = btn.dataset.id as Category | "all";
      setPressed(btn, id === this.category);
      btn.disabled = !!cats && id !== "all" && !cats.has(id);
    }
    for (const btn of this.diffBtns) {
      const id = btn.dataset.id as Difficulty | "mixed";
      setPressed(btn, id === this.difficulty);
      btn.disabled = !!diffs && id !== "mixed" && !diffs.has(id);
    }
    this.syncFocus();
  }

  /** "Weak characters" needs some finished runs; until then the note says so (SHIG 13, 66). */
  private syncFocus(): void {
    const weak = weakChars(safeStore);
    if (this.focus === "weak" && weak.length === 0) this.focus = "any";
    for (const btn of this.focusBtns) {
      const id = btn.dataset.id as Focus;
      setPressed(btn, id === this.focus);
      btn.disabled = id === "weak" && weak.length === 0;
    }
    const notes: Record<Focus, string> = {
      any:
        weak.length > 0
          ? `最近つまずきやすい文字: ${charList(weak)}`
          : "クリアを重ねると、苦手な文字の多い問題を選んで練習できます",
      new: "まだクリアしていない問題から出します",
      weak: `次の文字が多い問題から出します: ${charList(weak)}`,
    };
    byId("focus-note").textContent = notes[this.focus];
  }

  // ---- results ----
  /** The way from "this went wrong" to practising exactly that (SHIG 55, 89). */
  private renderWeakPractice(): void {
    const weak = weakChars(safeStore);
    byId("weak-practice").hidden = weak.length === 0;
    byId("btn-weak").hidden = this.focus === "weak";
    byId("weak-text").textContent = `最近つまずきやすい文字: ${charList(weak)}`;
  }

  /** Snippet identity and the next rank to aim for (SHIG 24, 55, 89). */
  private renderContext(data: ResultData): void {
    const meta = byId("result-meta");
    meta.textContent = "";
    const lang = document.createElement("span");
    lang.className = "meta-lang";
    lang.textContent = LANGUAGE_LABELS[data.snippet.language];
    meta.append(
      lang,
      ` · ${CATEGORY_LABELS[data.snippet.category]} · ${DIFFICULTY_LABELS[data.snippet.difficulty]} · ${data.snippet.label}`,
    );
    byId("result-goal").textContent = goalLine(data.wpm, data.accuracy);
  }

  private populateResults(data: ResultData): void {
    byId("result-rank").textContent = data.rank;
    // Color the heading (not the inner span) so the glow keeps following the rank.
    byId("result-heading").style.color = RANK_COLOR[data.rank];

    byId("result-wpm").textContent = String(data.wpm);
    byId("result-acc").textContent = `${Math.round(data.accuracy * 100)}%`;
    byId("result-score").textContent = String(data.score);
    byId("result-combo").textContent = String(data.maxCombo);

    const bestEl = byId("result-best");
    bestEl.style.cssText = "font-size:12px;letter-spacing:0.12em;color:var(--dim);font-family:ui-monospace,monospace;";
    bestEl.textContent = bestLine(data);

    const box = byId("mistakes");
    box.innerHTML = "";
    const title = document.createElement("h2");

    if (data.misses.length === 0) {
      title.textContent = data.improved ? "ノーミス · ベスト更新 🎉" : "ノーミス 🎯";
      box.appendChild(title);
      return;
    }

    title.textContent = data.improved ? "弱点分析 · ベスト更新 🎉" : "弱点分析（つまずいた記号）";
    box.appendChild(title);

    const max = data.misses[0].count;
    for (const m of data.misses) {
      const row = document.createElement("div");
      row.className = "miss-row";

      const key = document.createElement("span");
      key.className = "miss-key";
      key.textContent = charLabel(m.char);

      const bar = document.createElement("div");
      bar.className = "miss-bar";
      bar.setAttribute("aria-hidden", "true"); // the count next to it carries the value
      bar.style.width = `${Math.max(12, (m.count / max) * 240)}px`;

      const count = document.createElement("span");
      count.className = "miss-count";
      count.textContent = `×${m.count}`;

      row.append(key, bar, count);
      box.appendChild(row);
    }
  }
}
