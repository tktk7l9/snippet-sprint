import { describe, expect, it } from "vitest";
import { TypingSession } from "./typing.js";

describe("TypingSession", () => {
  it("advances on correct input and flags mistakes", () => {
    const s = new TypingSession("ab");
    expect(s.index).toBe(0);
    expect(s.hasError).toBe(false);
    expect(s.isComplete()).toBe(false);
    expect(s.progress).toBe(0);

    const r1 = s.input("a");
    expect(r1).toEqual({ correct: true, completed: false, expected: "a", advanced: 1 });
    expect(s.index).toBe(1);
    expect(s.cells[0].status).toBe("correct");

    const wrong = s.input("x");
    expect(wrong).toEqual({ correct: false, completed: false, expected: "b", advanced: 0 });
    expect(s.hasError).toBe(true);
    expect(s.mistakes).toBe(1);
    expect(s.index).toBe(1);

    const r2 = s.input("b");
    expect(r2.correct).toBe(true);
    expect(r2.completed).toBe(true);
    expect(s.isComplete()).toBe(true);
    expect(s.progress).toBe(1);
    expect(s.keystrokes).toBe(3);
  });

  it("reports fractional progress mid-snippet", () => {
    const s = new TypingSession("abcd");
    s.input("a");
    expect(s.progress).toBe(0.25);
  });

  it("ignores input once complete", () => {
    const s = new TypingSession("a");
    s.input("a");
    const after = s.input("z");
    expect(after).toEqual({ correct: false, completed: true, expected: "", advanced: 0 });
  });

  it("auto-skips space indentation after a newline", () => {
    const s = new TypingSession("a\n  b");
    s.input("a");
    const nl = s.input("\n");
    expect(nl.correct).toBe(true);
    expect(nl.advanced).toBe(3); // newline + two skipped spaces
    expect(s.index).toBe(4);
    expect(s.cells[2].auto).toBe(true);
    expect(s.cells[2].status).toBe("correct");
    expect(s.input("b").completed).toBe(true);
  });

  it("auto-skips tab indentation after a newline", () => {
    const s = new TypingSession("a\n\tb");
    s.input("a");
    const nl = s.input("\n");
    expect(nl.advanced).toBe(2);
    expect(s.cells[2].char).toBe("\t");
    expect(s.cells[2].auto).toBe(true);
  });

  it("can complete by skipping trailing indentation", () => {
    const s = new TypingSession("a\n  ");
    s.input("a");
    const nl = s.input("\n");
    expect(nl.completed).toBe(true);
    expect(nl.advanced).toBe(3);
    expect(s.isComplete()).toBe(true);
  });

  it("backspaces a settled cell when there is no outstanding mistake", () => {
    const s = new TypingSession("ab");
    s.input("a");
    expect(s.backspace()).toBe("taken-back");
    expect(s.index).toBe(0);
    expect(s.cells[0].status).toBe("pending");
    expect(s.cells[0].auto).toBe(false);
    expect(s.hasError).toBe(false);
  });

  it("only clears the mistake on backspace, keeping correct input (SHIG 38, 54)", () => {
    const s = new TypingSession("ab");
    s.input("a");
    s.input("y"); // wrong -> errored, cursor stays on "b"
    expect(s.hasError).toBe(true);
    expect(s.backspace()).toBe("error-cleared");
    expect(s.hasError).toBe(false);
    expect(s.index).toBe(1);
    expect(s.cells[0].status).toBe("correct");
    // A second backspace now steps back as usual.
    expect(s.backspace()).toBe("taken-back");
    expect(s.index).toBe(0);
  });

  it("takes auto-filled indentation back together with its line break", () => {
    const s = new TypingSession("a\n  b");
    s.input("a");
    s.input("\n");
    expect(s.index).toBe(4);
    expect(s.backspace()).toBe("taken-back");
    expect(s.index).toBe(1); // on the line break, not inside the spaces nobody typed
    expect(s.cells.slice(1, 4).every((c) => c.status === "pending" && !c.auto)).toBe(true);
    s.input("\n");
    expect(s.input("b").completed).toBe(true);
  });

  it("does nothing when backspacing at the start with nothing to clear", () => {
    const s = new TypingSession("ab");
    expect(s.backspace()).toBe("nothing");
    expect(s.hasError).toBe(false);
  });

  it("clears a mistake at the start without stepping back", () => {
    const s = new TypingSession("ab");
    s.input("x"); // wrong, still at index 0
    expect(s.backspace()).toBe("error-cleared");
    expect(s.hasError).toBe(false);
    expect(s.index).toBe(0);
    expect(s.backspace()).toBe("nothing");
  });

  it("handles an empty target", () => {
    const s = new TypingSession("");
    expect(s.cells).toHaveLength(0);
    expect(s.isComplete()).toBe(true);
    expect(s.progress).toBe(1);
    expect(s.input("x").completed).toBe(true);
    expect(s.backspace()).toBe("nothing");
  });
});
