import { describe, test, expect } from "bun:test";
import { buildPrompt, extractTriggerComment } from "../../src/gitlab/prompt";
import type {
  GitLabIssueData,
  GitLabMRData,
} from "../../src/gitlab/data/fetcher";

const AUTHOR = { username: "alice", name: "Alice" };

const MR: GitLabMRData = {
  iid: 3,
  title: "Add parser",
  description: "",
  state: "opened",
  sourceBranch: "feature",
  targetBranch: "main",
  author: AUTHOR,
  changes: [
    {
      old_path: "a.ts",
      new_path: "a.ts",
      new_file: true,
      renamed_file: false,
      deleted_file: false,
      diff: "+const a = 1;",
    },
  ],
  discussions: [
    {
      id: "d1",
      notes: [
        {
          id: 1,
          body: "Looks good",
          author: AUTHOR,
          created_at: "2026-01-01",
        },
      ],
    },
  ],
  diffRefs: { base_sha: "b", head_sha: "h", start_sha: "s" },
  projectId: "1",
  webUrl: "https://gitlab.example.com/g/p/-/merge_requests/3",
};

const ISSUE: GitLabIssueData = {
  iid: 8,
  title: "Crash on start",
  description: "Stack trace...",
  state: "opened",
  author: AUTHOR,
  labels: [],
  discussions: [],
  projectId: "1",
  webUrl: "https://gitlab.example.com/g/p/-/issues/8",
};

describe("buildPrompt", () => {
  test("merge request prompt includes diff, discussions and user request", () => {
    const prompt = buildPrompt(
      { kind: "merge_request", data: MR },
      { triggerComment: "@claude review this", directPrompt: "review this" },
    );

    expect(prompt).toContain(
      "**Source Branch:** feature → **Target Branch:** main",
    );
    expect(prompt).toContain("📄 New File: `a.ts`");
    expect(prompt).toContain("+const a = 1;");
    expect(prompt).toContain("**Alice** (2026-01-01):\nLooks good");
    expect(prompt).toContain(
      "<user_request>\n@claude review this\n</user_request>",
    );
    expect(prompt).toContain("No description provided");
  });

  test("issue prompt falls back to defaults", () => {
    const prompt = buildPrompt(
      { kind: "issue", data: ISSUE },
      { triggerComment: "", directPrompt: "" },
    );

    expect(prompt).toContain("**Labels:** None");
    expect(prompt).toContain("No existing comments");
    expect(prompt).toContain("Please analyze this issue");
    expect(prompt).not.toContain("<user_request>");
  });

  test("project prompt uses direct prompt", () => {
    const prompt = buildPrompt(
      {
        kind: "project",
        data: { projectId: "1", host: "https://h", userName: "" },
      },
      { triggerComment: "", directPrompt: "Summarise the repo" },
    );

    expect(prompt).toContain("**User:** Unknown");
    expect(prompt).toContain("Summarise the repo");
  });
});

describe("extractTriggerComment", () => {
  test("returns note text for note events", () => {
    expect(
      extractTriggerComment({
        object_kind: "note",
        object_attributes: { note: "@claude hi" },
      }),
    ).toBe("@claude hi");
  });

  test("returns description for issue events", () => {
    expect(
      extractTriggerComment({
        object_kind: "issue",
        object_attributes: { description: "@claude fix" },
      }),
    ).toBe("@claude fix");
  });

  test("returns empty string without payload", () => {
    expect(extractTriggerComment(null)).toBe("");
  });
});
