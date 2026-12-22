import { describe, test, expect } from "bun:test";
import {
  buildRunEnv,
  resolveTargetRun,
  sanitizeBranchSlug,
  type CentralApi,
  type IssueInfo,
  type MergeRequestInfo,
  type NoteInfo,
} from "../../src/central/resolve";
import { parseAllowlist, type NotePointer } from "../../src/central/payload";

const PROJECT = {
  id: 10,
  path_with_namespace: "group/app",
  default_branch: "main",
  http_url_to_repo: "https://gitlab.example.com/group/app.git",
};

const MR_POINTER: NotePointer = {
  projectId: 10,
  noteId: 555,
  noteableType: "MergeRequest",
  resourceIid: 4,
  noteText: "@claude please review",
};

const ISSUE_POINTER: NotePointer = {
  ...MR_POINTER,
  noteableType: "Issue",
  resourceIid: 9,
};

type FakeState = {
  note?: Partial<NoteInfo>;
  mr?: Partial<MergeRequestInfo>;
  issue?: Partial<IssueInfo>;
  accessLevel?: number;
  botUsername?: string;
};

function fakeApi(state: FakeState = {}) {
  const createdBranches: Array<{ branch: string; ref: string }> = [];
  const api: CentralApi = {
    getProject: async () => PROJECT,
    getNote: async () => ({
      id: 555,
      body: "@claude please review",
      system: false,
      author: { username: "alice" },
      ...state.note,
    }),
    getMergeRequest: async () => ({
      iid: 4,
      state: "opened",
      source_branch: "feature/login",
      source_project_id: 10,
      ...state.mr,
    }),
    getIssue: async () => ({
      iid: 9,
      title: "Crash on Start!",
      state: "opened",
      ...state.issue,
    }),
    getAccessLevel: async () => state.accessLevel ?? 30,
    getCurrentUsername: async () => state.botUsername ?? "claude-bot",
    createBranch: async (_projectId, branch, ref) => {
      createdBranches.push({ branch, ref });
    },
  };
  return { api, createdBranches };
}

const OPTIONS = {
  triggerPhrase: "@claude",
  allowlist: parseAllowlist("group/app"),
  now: () => 1700000000000,
};

describe("resolveTargetRun", () => {
  test("runs on the MR source branch for a valid MR comment", async () => {
    const { api } = fakeApi();

    const result = await resolveTargetRun(api, MR_POINTER, OPTIONS);

    expect(result).toEqual({
      status: "run",
      run: {
        project: PROJECT,
        resourceType: "merge_request",
        resourceIid: 4,
        branch: "feature/login",
        author: "alice",
        noteBody: "@claude please review",
        noteableType: "MergeRequest",
        directPrompt: "please review",
      },
    });
  });

  test("creates a branch from the default branch for issue comments", async () => {
    const { api, createdBranches } = fakeApi();

    const result = await resolveTargetRun(api, ISSUE_POINTER, OPTIONS);

    const expectedBranch = "claude/issue-9-crash-on-start-1700000000000";
    expect(createdBranches).toEqual([{ branch: expectedBranch, ref: "main" }]);
    expect(result.status === "run" && result.run.branch).toBe(expectedBranch);
  });

  test("skips without API calls when the payload has no mention", async () => {
    const { api } = fakeApi();
    const result = await resolveTargetRun(
      api,
      { ...MR_POINTER, noteText: "lgtm" },
      OPTIONS,
    );
    expect(result).toEqual({
      status: "skip",
      reason: "comment does not mention @claude",
    });
  });

  test("uses the API note, not the forged payload text", async () => {
    const { api } = fakeApi({ note: { body: "just a normal comment" } });
    const result = await resolveTargetRun(api, MR_POINTER, OPTIONS);
    expect(result.status).toBe("skip");
  });

  test("skips projects outside the allow-list", async () => {
    const { api } = fakeApi();
    const result = await resolveTargetRun(api, MR_POINTER, {
      ...OPTIONS,
      allowlist: parseAllowlist("group/other"),
    });
    expect(result).toEqual({
      status: "skip",
      reason: "project group/app is not in CLAUDE_ALLOWED_PROJECTS",
    });
  });

  test("skips the bot's own comments", async () => {
    const { api } = fakeApi({ botUsername: "alice" });
    const result = await resolveTargetRun(api, MR_POINTER, OPTIONS);
    expect(result).toEqual({
      status: "skip",
      reason: "comment was written by the bot itself",
    });
  });

  test("skips authors below Developer and does not create branches", async () => {
    const { api, createdBranches } = fakeApi({ accessLevel: 20 });
    const result = await resolveTargetRun(api, ISSUE_POINTER, OPTIONS);
    expect(result).toEqual({
      status: "skip",
      reason: "alice needs at least Developer access",
    });
    expect(createdBranches).toEqual([]);
  });

  test("skips system notes", async () => {
    const { api } = fakeApi({ note: { system: true } });
    expect((await resolveTargetRun(api, MR_POINTER, OPTIONS)).status).toBe(
      "skip",
    );
  });

  test("skips merged MRs and fork MRs", async () => {
    const merged = fakeApi({ mr: { state: "merged" } });
    expect(await resolveTargetRun(merged.api, MR_POINTER, OPTIONS)).toEqual({
      status: "skip",
      reason: "MR !4 is merged",
    });

    const fork = fakeApi({ mr: { source_project_id: 99 } });
    expect(await resolveTargetRun(fork.api, MR_POINTER, OPTIONS)).toEqual({
      status: "skip",
      reason: "MRs from forks are not supported",
    });
  });

  test("skips closed issues", async () => {
    const { api } = fakeApi({ issue: { state: "closed" } });
    expect(await resolveTargetRun(api, ISSUE_POINTER, OPTIONS)).toEqual({
      status: "skip",
      reason: "issue #9 is closed",
    });
  });
});

describe("buildRunEnv", () => {
  test("describes the target project for the shared entrypoint", () => {
    const env = buildRunEnv(
      {
        project: PROJECT,
        resourceType: "merge_request",
        resourceIid: 4,
        branch: "feature/login",
        author: "alice",
        noteBody: "@claude please review",
        noteableType: "MergeRequest",
        directPrompt: "please review",
      },
      "@claude",
    );

    expect(env).toMatchObject({
      CI_PROJECT_ID: "10",
      CI_PROJECT_PATH: "group/app",
      CI_DEFAULT_BRANCH: "main",
      CLAUDE_TRIGGER: "true",
      CLAUDE_RESOURCE_TYPE: "merge_request",
      CLAUDE_RESOURCE_ID: "4",
      CLAUDE_AUTHOR: "alice",
      CLAUDE_BRANCH: "feature/login",
      DIRECT_PROMPT: "please review",
    });
    expect(JSON.parse(env.GITLAB_WEBHOOK_PAYLOAD!)).toMatchObject({
      object_kind: "note",
      user: { username: "alice" },
      object_attributes: { noteable_type: "MergeRequest" },
    });
  });
});

describe("sanitizeBranchSlug", () => {
  test("lowercases, dashes and trims", () => {
    expect(sanitizeBranchSlug("  Fix: Crash on Start!! ")).toBe(
      "fix-crash-on-start",
    );
  });

  test("limits length without trailing dash", () => {
    const slug = sanitizeBranchSlug("a".repeat(39) + " bbbb");
    expect(slug.length).toBeLessThanOrEqual(40);
    expect(slug.endsWith("-")).toBe(false);
  });
});
