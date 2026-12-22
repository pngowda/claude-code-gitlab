/**
 * Clones the target project into a temporary directory.
 *
 * Credentials are passed to git through GIT_CONFIG_* environment variables,
 * so the token never appears in argv, the clone URL or .git/config.
 */

import { spawnSync } from "child_process";
import { mkdtempSync, rmSync } from "fs";
import { join } from "path";
import { getTempDirectory } from "../utils/temp-directory";

const CLONE_DEPTH = 50;

export function gitAuthEnv(token: string): Record<string, string> {
  const basic = Buffer.from(`oauth2:${token}`).toString("base64");
  return {
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: "http.extraHeader",
    GIT_CONFIG_VALUE_0: `Authorization: Basic ${basic}`,
    GIT_TERMINAL_PROMPT: "0",
  };
}

export type CloneOptions = {
  cloneUrl: string;
  branch: string;
  token: string;
  parentDir?: string;
};

export function cloneTarget(options: CloneOptions): string {
  const dir = mkdtempSync(
    join(options.parentDir ?? getTempDirectory(), "target-"),
  );
  const result = spawnSync(
    "git",
    [
      "clone",
      "--quiet",
      "--depth",
      String(CLONE_DEPTH),
      "--branch",
      options.branch,
      "--single-branch",
      options.cloneUrl,
      dir,
    ],
    {
      encoding: "utf-8",
      env: { ...process.env, ...gitAuthEnv(options.token) },
    },
  );

  if (result.error || result.status !== 0) {
    removeWorkspace(dir);
    const detail = result.error?.message ?? result.stderr.trim();
    throw new Error(`git clone of ${options.cloneUrl} failed: ${detail}`);
  }
  return dir;
}

export function removeWorkspace(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}
