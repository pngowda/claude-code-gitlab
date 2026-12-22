import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { execFileSync } from "child_process";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import {
  buildPushPlan,
  commitAndPush,
  extractMergeRequestUrl,
  hasUncommittedChanges,
} from "../../src/gitlab/git-changes";

const BASE_ENV = {
  CI_SERVER_URL: "https://gitlab.example.com",
  CI_PROJECT_PATH: "group/project",
  CI_DEFAULT_BRANCH: "main",
};

describe("buildPushPlan", () => {
  test("pushes MR changes to the MR source branch without creating an MR", () => {
    const plan = buildPushPlan({
      ...BASE_ENV,
      CLAUDE_RESOURCE_TYPE: "merge_request",
      CLAUDE_RESOURCE_ID: "12",
      CLAUDE_BRANCH: "feature/x",
    });

    expect(plan.kind).toBe("merge_request");
    expect(plan.branch).toBe("feature/x");
    expect(plan.shouldCreateMergeRequest).toBe(false);
  });

  test("issue changes go to the webhook-created branch and open an MR", () => {
    const plan = buildPushPlan({
      ...BASE_ENV,
      CLAUDE_RESOURCE_TYPE: "issue",
      CLAUDE_RESOURCE_ID: "7",
      CLAUDE_BRANCH: "claude/issue-7-crash-123",
      CLAUDE_AUTHOR: "alice",
    });

    expect(plan.branch).toBe("claude/issue-7-crash-123");
    expect(plan.shouldCreateMergeRequest).toBe(true);
    expect(plan.targetBranch).toBe("main");
    expect(plan.mergeRequestTitle).toBe("Apply Claude's changes for issue #7");
    expect(plan.mergeRequestDescription).toBe(
      "Automated MR by Claude. See https://gitlab.example.com/group/project/-/issues/7 for context. /cc @alice",
    );
  });

  test("generates a branch name when none is given", () => {
    const plan = buildPushPlan({
      ...BASE_ENV,
      CLAUDE_RESOURCE_TYPE: "issue",
      CLAUDE_RESOURCE_ID: "7",
    });

    expect(plan.branch).toMatch(/^claude\/issue-7-\d+$/);
  });
});

describe("extractMergeRequestUrl", () => {
  test("finds the MR link in GitLab push output", () => {
    const output = `remote:\nremote: View merge request for claude/x:\nremote:   https://gitlab.example.com/group/project/-/merge_requests/15\nremote:`;
    expect(extractMergeRequestUrl(output)).toBe(
      "https://gitlab.example.com/group/project/-/merge_requests/15",
    );
  });

  test("returns null when there is no MR link", () => {
    expect(extractMergeRequestUrl("Everything up-to-date")).toBeNull();
  });
});

describe("commitAndPush (local git)", () => {
  const originalCwd = process.cwd();
  let root: string;
  let remote: string;
  let work: string;

  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf-8" });

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "claude-code-gitlab-test-"));
    remote = join(root, "remote.git");
    work = join(root, "work");
    git(root, "init", "--bare", "-q", remote);
    git(root, "init", "-q", "-b", "main", work);
    git(work, "config", "user.name", "Test");
    git(work, "config", "user.email", "test@example.com");
    git(work, "remote", "add", "origin", remote);
    writeFileSync(join(work, "README.md"), "hello\n");
    git(work, "add", ".");
    git(work, "commit", "-q", "-m", "init");
    process.chdir(work);
  });

  afterEach(() => {
    process.chdir(originalCwd);
    rmSync(root, { recursive: true, force: true });
  });

  test("detects, commits and pushes working tree changes", () => {
    // Arrange
    expect(hasUncommittedChanges()).toBe(false);
    writeFileSync(join(work, "README.md"), "hello claude\n");
    expect(hasUncommittedChanges()).toBe(true);
    const plan = {
      ...buildPushPlan({
        ...BASE_ENV,
        CLAUDE_RESOURCE_TYPE: "merge_request",
        CLAUDE_RESOURCE_ID: "1",
        CLAUDE_BRANCH: "feature",
      }),
    };

    // Act
    const result = commitAndPush(plan);

    // Assert
    expect(result).toEqual({ branch: "feature", mergeRequestUrl: null });
    expect(hasUncommittedChanges()).toBe(false);
    const pushed = git(remote, "log", "-1", "--format=%s", "feature").trim();
    expect(pushed).toBe("fix: apply Claude's changes for !1");
  });
});
