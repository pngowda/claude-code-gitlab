import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import {
  getClaudeExecutionOutputPath,
  getClaudePromptPath,
  getTempDirectory,
} from "../../src/utils/temp-directory";

describe("temp-directory", () => {
  const originalBuildsDir = process.env.CI_BUILDS_DIR;
  let buildsDir: string;

  beforeEach(() => {
    buildsDir = mkdtempSync(join(tmpdir(), "claude-temp-test-"));
  });

  afterEach(() => {
    if (originalBuildsDir === undefined) delete process.env.CI_BUILDS_DIR;
    else process.env.CI_BUILDS_DIR = originalBuildsDir;
    rmSync(buildsDir, { recursive: true, force: true });
  });

  test("uses $CI_BUILDS_DIR/.claude-temp inside GitLab CI", () => {
    process.env.CI_BUILDS_DIR = buildsDir;

    const dir = getTempDirectory();

    expect(dir).toBe(join(buildsDir, ".claude-temp"));
    expect(existsSync(dir)).toBe(true);
  });

  test("falls back to the OS temp directory outside CI", () => {
    delete process.env.CI_BUILDS_DIR;
    expect(getTempDirectory()).toBe(tmpdir());
  });

  test("creates the prompts directory and returns file paths", () => {
    process.env.CI_BUILDS_DIR = buildsDir;

    const promptPath = getClaudePromptPath();

    expect(promptPath).toBe(
      join(buildsDir, ".claude-temp", "claude-prompts", "claude-prompt.txt"),
    );
    expect(existsSync(join(buildsDir, ".claude-temp", "claude-prompts"))).toBe(
      true,
    );
    expect(getClaudeExecutionOutputPath()).toBe(
      join(buildsDir, ".claude-temp", "claude-execution-output.json"),
    );
  });
});
