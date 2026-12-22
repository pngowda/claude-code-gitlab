/**
 * Temporary directory helpers for GitLab CI.
 *
 * Inside a GitLab job, files go under $CI_BUILDS_DIR/.claude-temp so they stay
 * within the job workspace. Outside CI, the OS temp directory is used.
 */

import { existsSync, mkdirSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

const GITLAB_TEMP_SUBDIR = ".claude-temp";

function ensureDir(path: string): string {
  if (!existsSync(path)) {
    mkdirSync(path, { recursive: true });
  }
  return path;
}

export function getTempDirectory(): string {
  if (process.env.CI_BUILDS_DIR) {
    return ensureDir(join(process.env.CI_BUILDS_DIR, GITLAB_TEMP_SUBDIR));
  }
  return tmpdir();
}

export function getTempSubdirectory(subdir: string): string {
  return ensureDir(join(getTempDirectory(), subdir));
}

export function getClaudePromptsDirectory(): string {
  return getTempSubdirectory("claude-prompts");
}

export function getClaudePromptPath(): string {
  return join(getClaudePromptsDirectory(), "claude-prompt.txt");
}

export function getClaudeExecutionOutputPath(): string {
  return join(getTempDirectory(), "claude-execution-output.json");
}
