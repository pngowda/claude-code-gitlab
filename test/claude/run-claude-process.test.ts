import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { runClaude } from "../../src/claude/run-claude";
import {
  extractFinalMessage,
  parseExecutionOutput,
} from "../../src/claude/output";

const FAKE_CLAUDE = join(import.meta.dir, "..", "fixtures", "fake-claude.js");
const COMMAND = [process.execPath, FAKE_CLAUDE] as const;

describe("runClaude (fake CLI)", () => {
  const originalBuildsDir = process.env.CI_BUILDS_DIR;
  let workDir: string;
  let promptPath: string;

  beforeEach(() => {
    workDir = mkdtempSync(join(tmpdir(), "claude-run-test-"));
    process.env.CI_BUILDS_DIR = workDir;
    promptPath = join(workDir, "prompt.txt");
    writeFileSync(promptPath, "explain the repo");
  });

  afterEach(() => {
    if (originalBuildsDir === undefined) delete process.env.CI_BUILDS_DIR;
    else process.env.CI_BUILDS_DIR = originalBuildsDir;
    rmSync(workDir, { recursive: true, force: true });
  });

  test("pipes the prompt, passes args and writes a JSON array execution file", async () => {
    // Act
    const result = await runClaude(
      promptPath,
      { model: "sonnet", maxTurns: "3" },
      { command: COMMAND, env: { ...process.env, FAKE_MARKER: "env-ok" } },
    );

    // Assert
    expect(result.exitCode).toBe(0);
    expect(result.executionFile).toBe(
      join(workDir, ".claude-temp", "claude-execution-output.json"),
    );
    const messages = parseExecutionOutput(
      readFileSync(result.executionFile, "utf-8"),
    );
    expect(messages[0] as unknown).toEqual({
      type: "system",
      args: [
        "-p",
        "--verbose",
        "--output-format",
        "stream-json",
        "--max-turns",
        "3",
        "--model",
        "sonnet",
      ],
    });
    expect(messages[1]?.message?.content?.[0]?.text).toBe(
      "prompt was: explain the repo",
    );
    expect(extractFinalMessage(messages)).toBe("done (env-ok)");
  });

  test("uses only the provided environment (secrets can be withheld)", async () => {
    process.env.FAKE_MARKER = "leaked";
    try {
      const result = await runClaude(
        promptPath,
        {},
        { command: COMMAND, env: { PATH: process.env.PATH } },
      );
      const messages = parseExecutionOutput(
        readFileSync(result.executionFile, "utf-8"),
      );
      expect(extractFinalMessage(messages)).toBe("done (no marker)");
    } finally {
      delete process.env.FAKE_MARKER;
    }
  });

  test("custom claudeEnv variables reach the process", async () => {
    const result = await runClaude(
      promptPath,
      { claudeEnv: "FAKE_MARKER: from-claude-env" },
      { command: COMMAND, env: { PATH: process.env.PATH } },
    );
    const messages = parseExecutionOutput(
      readFileSync(result.executionFile, "utf-8"),
    );
    expect(extractFinalMessage(messages)).toBe("done (from-claude-env)");
  });

  test("returns the CLI exit code on failure", async () => {
    const result = await runClaude(
      promptPath,
      {},
      { command: COMMAND, env: { ...process.env, FAKE_EXIT_CODE: "3" } },
    );
    expect(result.exitCode).toBe(3);
  });

  test("returns 1 when the executable cannot be started", async () => {
    const result = await runClaude(
      promptPath,
      {},
      { command: [join(workDir, "does-not-exist")] },
    );
    expect(result.exitCode).toBe(1);
  });

  test("rejects when the prompt file is missing", async () => {
    await expect(
      runClaude(join(workDir, "missing.txt"), {}, { command: COMMAND }),
    ).rejects.toThrow();
  });
});
