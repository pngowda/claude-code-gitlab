#!/usr/bin/env bun

/**
 * Central-project entrypoint (no webhook server).
 *
 * Target projects point their Comments webhook at this project's pipeline
 * trigger URL. This script verifies the comment via the API, clones the target
 * project and runs the shared gitlab_entrypoint inside the clone.
 */

import { spawnSync } from "child_process";
import { join } from "path";
import { getToken } from "../providers/provider-factory";
import {
  parseAllowlist,
  parseNotePointer,
  readTriggerPayload,
} from "../central/payload";
import {
  buildRunEnv,
  CENTRAL_ONLY_ENV_VARS,
  resolveTargetRun,
} from "../central/resolve";
import { createCentralApi } from "../central/gitlab-api";
import { cloneTarget, removeWorkspace } from "../central/workspace";

const DEFAULT_TRIGGER_PHRASE = "@claude";
const DEFAULT_GITLAB_HOST = "https://gitlab.com";
const SHARED_ENTRYPOINT = join(import.meta.dir, "gitlab_entrypoint.ts");

function childEnv(overrides: Record<string, string>): NodeJS.ProcessEnv {
  const blocked = new Set<string>(CENTRAL_ONLY_ENV_VARS);
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !blocked.has(key)),
  );
  return { ...inherited, ...overrides };
}

async function run(): Promise<number> {
  const triggerPhrase =
    process.env.TRIGGER_PHRASE ||
    process.env.CLAUDE_TRIGGER_PHRASE ||
    DEFAULT_TRIGGER_PHRASE;

  const pointer = parseNotePointer(readTriggerPayload());
  if (!pointer) {
    console.log("Skipping: payload is not an MR or issue comment");
    return 0;
  }

  const allowlistValue = process.env.CLAUDE_ALLOWED_PROJECTS;
  if (!allowlistValue?.trim()) {
    console.error(
      'CLAUDE_ALLOWED_PROJECTS is required (project paths, or "*" for all)',
    );
    return 1;
  }

  const token = getToken();
  const host = process.env.CI_SERVER_URL || DEFAULT_GITLAB_HOST;
  const resolved = await resolveTargetRun(
    createCentralApi(host, token),
    pointer,
    { triggerPhrase, allowlist: parseAllowlist(allowlistValue) },
  );

  if (resolved.status === "skip") {
    console.log(`Skipping: ${resolved.reason}`);
    return 0;
  }

  const { run: target } = resolved;
  console.log(
    `Running for ${target.project.path_with_namespace} ${target.resourceType} ${target.resourceIid} on ${target.branch} (by ${target.author})`,
  );

  const workspace = cloneTarget({
    cloneUrl: target.project.http_url_to_repo,
    branch: target.branch,
    token,
  });

  try {
    const result = spawnSync(process.execPath, ["run", SHARED_ENTRYPOINT], {
      cwd: workspace,
      stdio: "inherit",
      env: childEnv(buildRunEnv(target, triggerPhrase)),
    });
    if (result.error) {
      throw new Error(`Failed to start entrypoint: ${result.error.message}`);
    }
    return result.status ?? 1;
  } finally {
    // The clone's .git/config holds push credentials after a push.
    removeWorkspace(workspace);
  }
}

if (import.meta.main) {
  run().then(
    (code) => process.exit(code),
    (error) => {
      console.error(
        "Central entrypoint failed:",
        error instanceof Error ? error.message : error,
      );
      process.exit(1);
    },
  );
}
