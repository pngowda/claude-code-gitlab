import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { execFileSync } from "child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { pathToFileURL } from "url";
import {
  cloneTarget,
  gitAuthEnv,
  removeWorkspace,
} from "../../src/central/workspace";

describe("gitAuthEnv", () => {
  test("passes the token as a Basic auth header via GIT_CONFIG_* env", () => {
    const env = gitAuthEnv("secret-token");
    const expected = Buffer.from("oauth2:secret-token").toString("base64");

    expect(env).toEqual({
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "http.extraHeader",
      GIT_CONFIG_VALUE_0: `Authorization: Basic ${expected}`,
      GIT_TERMINAL_PROMPT: "0",
    });
  });
});

describe("cloneTarget (local repo)", () => {
  let root: string;
  let remoteUrl: string;

  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf-8" });

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "clone-test-"));
    const source = join(root, "source");
    git(root, "init", "-q", "-b", "main", source);
    git(source, "config", "user.name", "Test");
    git(source, "config", "user.email", "test@example.com");
    writeFileSync(join(source, "README.md"), "hello\n");
    git(source, "add", ".");
    git(source, "commit", "-q", "-m", "init");
    git(source, "branch", "feature");
    remoteUrl = pathToFileURL(source).toString();
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  test("clones the requested branch without storing the token", () => {
    const dir = cloneTarget({
      cloneUrl: remoteUrl,
      branch: "feature",
      token: "secret-token",
      parentDir: root,
    });

    expect(git(dir, "rev-parse", "--abbrev-ref", "HEAD").trim()).toBe(
      "feature",
    );
    expect(readFileSync(join(dir, ".git", "config"), "utf-8")).not.toContain(
      "secret-token",
    );

    removeWorkspace(dir);
    expect(existsSync(dir)).toBe(false);
  });

  test("throws and cleans up when the branch does not exist", () => {
    expect(() =>
      cloneTarget({
        cloneUrl: remoteUrl,
        branch: "missing",
        token: "t",
        parentDir: root,
      }),
    ).toThrow("git clone of");
  });
});
