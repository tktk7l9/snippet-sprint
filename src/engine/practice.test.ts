import { beforeEach, describe, expect, it } from "vitest";
import { progressLine, saveRun, typedText, weakChars, type FinishedRun } from "./practice.js";
import type { RecordStore } from "./records.js";

const CHARS_KEY = "snippet-sprint:chars:v1";
const RUNS_KEY = "snippet-sprint:runs:v1";

class MapStore implements RecordStore {
  readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

let store: MapStore;
beforeEach(() => {
  store = new MapStore();
});

function run(code: string, misses: Record<string, number> = {}, overrides: Partial<FinishedRun> = {}): void {
  saveRun(store, { code, misses: new Map(Object.entries(misses)), wpm: 40, accuracy: 0.9, ...overrides });
}

describe("typedText", () => {
  it("leaves out the indentation the game fills in, but not other spaces", () => {
    expect(typedText("  if a {\n    b\n\t\tc\n}")).toBe("  if a {\nb\nc\n}");
  });
});

describe("weakChars", () => {
  it("is empty before any run and after clean runs", () => {
    expect(weakChars(store)).toEqual([]);
    run("a;b;c;");
    expect(weakChars(store)).toEqual([]);
  });

  it("adds up over runs: one slip is not a weakness, a second one is", () => {
    run("a;b;", { ";": 1 });
    expect(weakChars(store)).toEqual([]);
    run("c;d;", { ";": 1 });
    // 2 misses against 4 hits.
    expect(weakChars(store)).toEqual([{ char: ";", rate: 2 / 6 }]);
  });

  it("puts the worst first, breaks ties by character, and stops at five", () => {
    run("{}[]();", { "{": 4, "}": 2, "[": 3, "]": 3, "(": 2, ")": 9 });
    expect(weakChars(store).map(({ char }) => char)).toEqual([")", "{", "[", "]", "("]);
  });

  it("ignores rare slips on a character that is typed a lot", () => {
    run("e".repeat(50), { e: 2 });
    expect(weakChars(store)).toEqual([]);
  });

  it("leaves out spaces and line breaks, which every snippet is full of", () => {
    run("a b\nc", { " ": 5, "\n": 5 });
    expect(weakChars(store)).toEqual([]);
  });

  it("forgets a weakness once the character has been typed cleanly for a while", () => {
    run(";".repeat(10), { ";": 5 });
    expect(weakChars(store)).toHaveLength(1);
    for (let i = 0; i < 12; i++) run(";".repeat(10));
    expect(weakChars(store)).toEqual([]);
  });

  it("a single run longer than the window replaces what was known before", () => {
    run(";;", { ";": 2 });
    run(";".repeat(80));
    expect(JSON.parse(store.map.get(CHARS_KEY)!)).toEqual([[";", 80, 0]]);
  });

  it.each([
    ["broken JSON", "{oops"],
    ["another shape", '{"a": 1}'],
    ["entries of another shape", '["x", [1, 2, 3], [";", -1, 2], [";", 1, "2"], [";", 1, null]]'],
  ])("survives %s in the store", (_name, raw) => {
    store.setItem(CHARS_KEY, raw);
    expect(weakChars(store)).toEqual([]);
  });

  it("counts an unlikely entry without hits instead of dividing by zero", () => {
    store.setItem(CHARS_KEY, '[["a", 0, 0], ["b", 0, 3]]');
    expect(weakChars(store)).toEqual([{ char: "b", rate: 1 }]);
    run("a");
    expect(JSON.parse(store.map.get(CHARS_KEY)!)).toContainEqual(["a", 1, 0]);
  });
});

describe("progressLine", () => {
  it("is empty before the first clear", () => {
    expect(progressLine(store, 0)).toBe("");
  });

  it("shows only the count for records from before the history was kept", () => {
    expect(progressLine(store, 12)).toBe("クリア 12問");
  });

  it("names the last run, then averages the recent ones", () => {
    run("a", {}, { wpm: 31, accuracy: 0.904 });
    expect(progressLine(store, 1)).toBe("クリア 1問 · 前回 WPM 31・正確率 90%");
    run("a", {}, { wpm: 40, accuracy: 1 });
    expect(progressLine(store, 2)).toBe("クリア 2問 · 直近2回の平均 WPM 36・正確率 95%");
  });

  it("compares the last ten runs with the ten before, up or down", () => {
    for (let i = 0; i < 10; i++) run("a", {}, { wpm: 40 });
    expect(progressLine(store, 5)).not.toContain("その前");
    for (let i = 0; i < 10; i++) run("a", {}, { wpm: 46 });
    expect(progressLine(store, 5)).toBe(
      "クリア 5問 · 直近10回の平均 WPM 46・正確率 90% · その前の10回より WPM +6",
    );
    for (let i = 0; i < 10; i++) run("a", {}, { wpm: 43 });
    expect(progressLine(store, 5)).toContain("その前の10回より WPM −3");
    // Older runs than the two averages need are dropped.
    expect(JSON.parse(store.map.get(RUNS_KEY)!)).toHaveLength(20);
  });

  it("drops stored runs of another shape", () => {
    store.setItem(RUNS_KEY, '[null, 5, {"wpm": "fast", "accuracy": 1}, {"wpm": 50}, {"wpm": 50, "accuracy": 1}]');
    expect(progressLine(store, 1)).toBe("クリア 1問 · 前回 WPM 50・正確率 100%");
    store.setItem(RUNS_KEY, '{"wpm": 50}');
    expect(progressLine(store, 1)).toBe("クリア 1問");
  });
});
