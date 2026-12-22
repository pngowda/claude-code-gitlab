import { describe, test, expect } from "bun:test";
import {
  extractExecutionDetails,
  extractFinalMessage,
  parseExecutionOutput,
  parseJsonLines,
} from "../../src/claude/output";

const ASSISTANT = {
  type: "assistant",
  message: { content: [{ type: "text", text: "Looking at the code" }] },
};
const RESULT = {
  type: "result",
  result: "Final answer",
  total_cost_usd: 0.0123,
  duration_ms: 4500,
};

describe("parseJsonLines", () => {
  test("parses JSONL and skips non-JSON lines", () => {
    const text = `${JSON.stringify(ASSISTANT)}\nnot json\n\n${JSON.stringify(RESULT)}\n`;
    expect(parseJsonLines(text)).toEqual([ASSISTANT, RESULT]);
  });
});

describe("parseExecutionOutput", () => {
  test("parses a pretty-printed JSON array (execution file format)", () => {
    const text = JSON.stringify([ASSISTANT, RESULT], null, 2);
    expect(parseExecutionOutput(text)).toEqual([ASSISTANT, RESULT]);
  });

  test("parses JSONL", () => {
    const text = [ASSISTANT, RESULT].map((m) => JSON.stringify(m)).join("\n");
    expect(parseExecutionOutput(text)).toEqual([ASSISTANT, RESULT]);
  });
});

describe("extractFinalMessage", () => {
  test("prefers the result message", () => {
    expect(extractFinalMessage([ASSISTANT, RESULT])).toBe("Final answer");
  });

  test("falls back to the last assistant text", () => {
    const later = {
      type: "assistant",
      message: { content: [{ type: "text", text: "Done." }] },
    };
    expect(extractFinalMessage([ASSISTANT, later])).toBe("Done.");
  });

  test("returns empty string when nothing was said", () => {
    expect(extractFinalMessage([])).toBe("");
  });
});

describe("extractExecutionDetails", () => {
  test("reads total_cost_usd and duration_ms", () => {
    expect(extractExecutionDetails([RESULT])).toEqual({
      costUsd: 0.0123,
      durationMs: 4500,
    });
  });

  test("supports legacy cost_usd", () => {
    expect(
      extractExecutionDetails([
        { type: "result", cost_usd: 1, duration_ms: 2 },
      ]),
    ).toEqual({ costUsd: 1, durationMs: 2 });
  });

  test("returns null without a result message", () => {
    expect(extractExecutionDetails([ASSISTANT])).toBeNull();
  });
});
