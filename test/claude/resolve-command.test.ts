import { describe, test, expect } from "bun:test";
import { resolveClaudeCommand } from "../../src/claude/resolve-command";

describe("resolveClaudeCommand", () => {
  test("uses plain `claude` from PATH by default", () => {
    expect(resolveClaudeCommand({ PATH: "/usr/bin" })).toEqual(["claude"]);
  });

  test("CLAUDE_EXECUTABLE overrides the default", () => {
    expect(
      resolveClaudeCommand({ CLAUDE_EXECUTABLE: "/opt/tools/claude" }),
    ).toEqual(["/opt/tools/claude"]);
  });

  test("a .js CLAUDE_EXECUTABLE runs through node", () => {
    expect(
      resolveClaudeCommand({ CLAUDE_EXECUTABLE: "/opt/claude/cli.js" }),
    ).toEqual(["node", "/opt/claude/cli.js"]);
  });

  test("ignores a blank CLAUDE_EXECUTABLE", () => {
    expect(resolveClaudeCommand({ CLAUDE_EXECUTABLE: "  " })).toEqual([
      "claude",
    ]);
  });
});
