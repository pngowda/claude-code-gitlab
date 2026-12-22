import { describe, test, expect } from "bun:test";
import {
  extractDirectPrompt,
  mentionsTrigger,
} from "../../src/gitlab/validation/trigger";

describe("mentionsTrigger", () => {
  test("matches standalone mentions, case-insensitive", () => {
    expect(mentionsTrigger("@claude fix it", "@claude")).toBe(true);
    expect(mentionsTrigger("hey @Claude, help", "@claude")).toBe(true);
    expect(mentionsTrigger("ping\n@claude", "@claude")).toBe(true);
  });

  test("ignores embedded or longer handles", () => {
    expect(mentionsTrigger("email@claude.com", "@claude")).toBe(false);
    expect(mentionsTrigger("@claudebot help", "@claude")).toBe(false);
  });
});

describe("extractDirectPrompt", () => {
  test("returns the text after the mention", () => {
    expect(extractDirectPrompt("@claude  fix\nthe bug ", "@claude")).toBe(
      "fix\nthe bug",
    );
  });

  test("returns empty string for a bare mention", () => {
    expect(extractDirectPrompt("@claude", "@claude")).toBe("");
  });
});
