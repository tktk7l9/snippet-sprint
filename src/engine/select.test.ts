import { describe, expect, it } from "vitest";
import { selectSnippet, type SelectOptions } from "./select.js";
import type { Snippet } from "./content/types.js";

const pool: Snippet[] = [
  { id: "a", language: "ts", category: "basics", difficulty: "easy", label: "", description: "", code:"x" },
  { id: "b", language: "ts", category: "functions", difficulty: "hard", label: "", description: "", code:"y" },
  { id: "c", language: "py", category: "basics", difficulty: "easy", label: "", description: "", code:"z" },
];

const first = () => 0;

/** The filters under test, with the focus switched off unless a test sets it. */
function pick(
  opts: Pick<SelectOptions, "languages" | "difficulty" | "category"> & Partial<SelectOptions>,
  from: readonly Snippet[],
): Snippet {
  return selectSnippet({ focus: "any", weak: [], cleared: new Set(), ...opts }, from);
}

describe("selectSnippet", () => {
  it("filters by language", () => {
    const s = pick({ languages: ["ts"], difficulty: "mixed", category: "all", rng: first }, pool);
    expect(s.id).toBe("a");
  });

  it("falls back to the full pool when no language matches", () => {
    const s = pick({ languages: ["go"], difficulty: "mixed", category: "all", rng: first }, pool);
    expect(s.id).toBe("a");
  });

  it("applies a difficulty filter when it yields results", () => {
    const s = pick({ languages: ["ts"], difficulty: "hard", category: "all", rng: first }, pool);
    expect(s.id).toBe("b");
  });

  it("keeps the pool when the difficulty filter is empty", () => {
    const s = pick({ languages: ["py"], difficulty: "hard", category: "all", rng: first }, pool);
    expect(s.id).toBe("c"); // py has no "hard", so difficulty is ignored
  });

  it("applies a category filter when it yields results", () => {
    const s = pick({ languages: ["ts"], difficulty: "mixed", category: "functions", rng: first }, pool);
    expect(s.id).toBe("b");
  });

  it("keeps the pool when the category filter is empty", () => {
    const s = pick({ languages: ["ts"], difficulty: "mixed", category: "async", rng: first }, pool);
    expect(s.id).toBe("a");
  });

  it("excludes the previous id when alternatives exist", () => {
    const s = pick({ languages: ["ts"], difficulty: "mixed", category: "all", excludeId: "a", rng: first }, pool);
    expect(s.id).toBe("b");
  });

  it("ignores excludeId when only one candidate remains", () => {
    const s = pick({ languages: ["py"], difficulty: "mixed", category: "all", excludeId: "c", rng: first }, pool);
    expect(s.id).toBe("c");
  });

  it("keeps candidates when excludeId would empty them", () => {
    const dup: Snippet[] = [
      { id: "same", language: "ts", category: "basics", difficulty: "easy", label: "", description: "", code:"1" },
      { id: "same", language: "ts", category: "basics", difficulty: "easy", label: "", description: "", code:"2" },
    ];
    const s = pick({ languages: ["ts"], difficulty: "mixed", category: "all", excludeId: "same", rng: first }, dup);
    expect(s.id).toBe("same");
  });

  it("guards against rng returning 1", () => {
    const s = pick({ languages: ["ts"], difficulty: "mixed", category: "all", rng: () => 1 }, pool);
    expect(s.id).toBe("a"); // index out of range -> fallback to first candidate
  });

  it("replays the requested snippet regardless of filters and excludeId", () => {
    const s = pick({ languages: ["py"], difficulty: "easy", category: "basics", replayId: "b", excludeId: "b", rng: first }, pool);
    expect(s.id).toBe("b");
  });

  it("falls back to normal selection when the replay id is unknown", () => {
    const s = pick({ languages: ["py"], difficulty: "mixed", category: "all", replayId: "gone", rng: first }, pool);
    expect(s.id).toBe("c");
  });

  it("uses Math.random by default", () => {
    const s = pick({ languages: ["ts"], difficulty: "mixed", category: "all" }, pool);
    expect(["a", "b"]).toContain(s.id);
  });

  it("refuses an empty pool instead of returning nothing", () => {
    expect(() => pick({ languages: ["ts"], difficulty: "mixed", category: "all" }, [])).toThrow(/empty pool/);
  });

  describe("focus", () => {
    const mixed = { languages: ["ts", "py"], difficulty: "mixed", category: "all", rng: first } satisfies Partial<SelectOptions>;

    it("new: skips what was cleared, and serves everything once all is cleared", () => {
      expect(pick({ ...mixed, focus: "new", cleared: new Set(["a", "b"]) }, pool).id).toBe("c");
      expect(pick({ ...mixed, focus: "new", cleared: new Set(["a", "b", "c"]) }, pool).id).toBe("a");
    });

    const snippets = (codes: Record<string, string>): Snippet[] =>
      Object.entries(codes).map(([id, code]) => ({ ...pool[0], id, code }));
    const drawn = (from: readonly Snippet[], weak: SelectOptions["weak"], n = 60): Set<string> =>
      new Set(
        Array.from({ length: n }, (_, i) => pick({ ...mixed, focus: "weak", weak, rng: () => i / n }, from).id),
      );

    it("weak: draws from the snippets with the largest share of weak characters", () => {
      const from = snippets({ none: "abc", some: "a;bcdefgh", more: "a;b;", most: ";;;", few: "a;bcdefghijklmnop" });
      expect(drawn(from, [{ char: ";", rate: 0.3 }])).toEqual(new Set(["most", "more", "some"]));
    });

    it("weak: a character that goes wrong more often weighs more", () => {
      const from = snippets({ semi: "a;;;", brace: "a{{{", s2: "ab;;", b2: "ab{{" });
      const weak = [
        { char: "{", rate: 0.4 },
        { char: ";", rate: 0.1 },
      ];
      expect(drawn(from, weak)).toEqual(new Set(["brace", "b2", "semi"]));
    });

    it("weak: a larger pool offers its best fifth, so that practice varies", () => {
      const from = snippets(Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`s${i}`, ";" + "a".repeat(i)])));
      expect(drawn(from, [{ char: ";", rate: 0.3 }]).size).toBe(8);
    });

    it("weak: falls back to the whole pool when no snippet has a weak character", () => {
      expect(pick({ ...mixed, focus: "weak", weak: [{ char: "~", rate: 0.5 }] }, pool).id).toBe("a");
      expect(pick({ ...mixed, focus: "weak" }, pool).id).toBe("a");
    });
  });
});
