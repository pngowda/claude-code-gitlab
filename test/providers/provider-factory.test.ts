import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import {
  createProvider,
  getToken,
  resolveResourceIds,
} from "../../src/providers/provider-factory";

describe("getToken", () => {
  test("prefers CLAUDE_CODE_GL_ACCESS_TOKEN over GITLAB_TOKEN", () => {
    // Arrange
    const env = {
      CLAUDE_CODE_GL_ACCESS_TOKEN: "gl-access",
      GITLAB_TOKEN: "gitlab",
    };
    // Act & Assert
    expect(getToken(env)).toBe("gl-access");
  });

  test("falls back to GITLAB_TOKEN", () => {
    expect(getToken({ GITLAB_TOKEN: "gitlab" })).toBe("gitlab");
  });

  test("does not use the Claude OAuth token as a GitLab token", () => {
    expect(() => getToken({ CLAUDE_CODE_OAUTH_TOKEN: "claude-oauth" })).toThrow(
      "GitLab authentication required",
    );
  });

  test("skips unexpanded CI variable references", () => {
    const env = {
      CLAUDE_CODE_GL_ACCESS_TOKEN: "$CLAUDE_CODE_GL_ACCESS_TOKEN",
      GITLAB_TOKEN: "real-token",
    };
    expect(getToken(env)).toBe("real-token");
  });

  test("throws when no token is configured", () => {
    expect(() => getToken({})).toThrow(
      "GitLab authentication required: set one of CLAUDE_CODE_GL_ACCESS_TOKEN, GITLAB_TOKEN",
    );
  });
});

describe("resolveResourceIds", () => {
  test("maps webhook merge_request resource to mrIid", () => {
    expect(
      resolveResourceIds({
        CLAUDE_RESOURCE_TYPE: "merge_request",
        CLAUDE_RESOURCE_ID: "12",
      }),
    ).toEqual({ mrIid: "12" });
  });

  test("maps webhook issue resource to issueIid", () => {
    expect(
      resolveResourceIds({
        CLAUDE_RESOURCE_TYPE: "issue",
        CLAUDE_RESOURCE_ID: "7",
      }),
    ).toEqual({ issueIid: "7" });
  });

  test("uses CI_MERGE_REQUEST_IID in native MR pipelines", () => {
    expect(resolveResourceIds({ CI_MERGE_REQUEST_IID: "33" })).toEqual({
      mrIid: "33",
    });
  });

  test("treats untyped CLAUDE_RESOURCE_ID as an issue", () => {
    expect(resolveResourceIds({ CLAUDE_RESOURCE_ID: "5" })).toEqual({
      issueIid: "5",
    });
  });

  test("returns nothing when no resource is known", () => {
    expect(resolveResourceIds({})).toEqual({});
  });
});

describe("createProvider", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NODE_ENV: "test" };
    delete process.env.CI_MERGE_REQUEST_IID;
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  test("throws when CI_PROJECT_ID is missing", () => {
    delete process.env.CI_PROJECT_ID;
    expect(() => createProvider({ token: "t" })).toThrow("CI_PROJECT_ID");
  });

  test("targets the merge request for webhook MR comments", () => {
    process.env.CI_PROJECT_ID = "1";
    process.env.CLAUDE_RESOURCE_TYPE = "merge_request";
    process.env.CLAUDE_RESOURCE_ID = "42";

    const context = createProvider({ token: "t" }).getContext();

    expect(context.isPR).toBe(true);
    expect(context.entityNumber).toBe(42);
  });

  test("targets the issue for webhook issue comments", () => {
    process.env.CI_PROJECT_ID = "1";
    process.env.CLAUDE_RESOURCE_TYPE = "issue";
    process.env.CLAUDE_RESOURCE_ID = "9";

    const context = createProvider({ token: "t" }).getContext();

    expect(context.isPR).toBe(false);
    expect(context.entityNumber).toBe(9);
  });

  test("uses CLAUDE_AUTHOR as the actor", () => {
    process.env.CI_PROJECT_ID = "1";
    process.env.CLAUDE_AUTHOR = "alice";
    process.env.GITLAB_USER_LOGIN = "bot-owner";

    expect(createProvider({ token: "t" }).getContext().actor).toBe("alice");
  });
});
