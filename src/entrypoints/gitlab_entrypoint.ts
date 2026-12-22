#!/usr/bin/env bun

/**
 * GitLab CI entrypoint: prepare → run Claude → push changes → update comment.
 */

import { readFile } from "fs/promises";
import { prepare, PrepareError } from "./prepare";
import { runClaude } from "../claude/run-claude";
import { resolveClaudeCommand } from "../claude/resolve-command";
import { setupClaudeCodeSettings } from "../claude/setup-claude-code-settings";
import { validateEnvironmentVariables } from "../claude/validate-env";
import {
  extractExecutionDetails,
  extractFinalMessage,
  parseExecutionOutput,
  type ClaudeMessage,
} from "../claude/output";
import {
  buildPushPlan,
  commitAndPush,
  hasUncommittedChanges,
  type PushResult,
} from "../gitlab/git-changes";
import { formatTrackingComment } from "../gitlab/tracking-comment";
import type { GitLabProvider } from "../providers/gitlab-provider";

/** Secrets that must not be visible to Claude's tools. */
const SECRET_ENV_VARS = [
  "CLAUDE_CODE_GL_ACCESS_TOKEN",
  "GITLAB_TOKEN",
  "CI_JOB_TOKEN",
];

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function envWithoutSecrets(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !SECRET_ENV_VARS.includes(key),
    ),
  );
}

async function readClaudeMessages(path: string): Promise<ClaudeMessage[]> {
  try {
    return parseExecutionOutput(await readFile(path, "utf-8"));
  } catch (error) {
    console.error(`Could not read Claude output at ${path}: ${error}`);
    return [];
  }
}

async function pushChangesIfAny(
  provider: GitLabProvider,
  token: string,
): Promise<PushResult | null> {
  if (!hasUncommittedChanges()) {
    console.log("No file changes from Claude");
    return null;
  }
  await provider.setupGitAuth(token);
  const result = commitAndPush(buildPushPlan());
  console.log(
    result.mergeRequestUrl
      ? `Merge request: ${result.mergeRequestUrl}`
      : `Pushed to ${result.branch}`,
  );
  return result;
}

async function reportPrepareFailure(error: PrepareError): Promise<void> {
  console.error(`Prepare failed: ${error.message}`);
  if (!error.provider || error.commentId === null) return;
  try {
    await error.provider.updateComment(
      error.commentId,
      formatTrackingComment({
        isSuccess: false,
        jobUrl: error.provider.getJobUrl(),
        errorDetails: error.message,
      }),
    );
  } catch (updateError) {
    console.error("Failed to update tracking comment:", updateError);
  }
}

async function run(): Promise<number> {
  let prepared;
  try {
    prepared = await prepare();
  } catch (error) {
    if (error instanceof PrepareError) {
      await reportPrepareFailure(error);
    } else {
      console.error(`Prepare failed: ${errorMessage(error)}`);
    }
    return 1;
  }

  if (prepared.status === "skipped") {
    console.log(`✅ Nothing to do: ${prepared.reason}`);
    return 0;
  }

  const { provider, token, commentId, promptPath } = prepared;
  let errorDetails: string | undefined;
  let messages: ClaudeMessage[] = [];
  let pushResult: PushResult | null = null;
  let isSuccess = false;

  try {
    // On a runner where Claude is already installed and authenticated
    // (e.g. `claude login`), keep its auth and ~/.claude settings as they are.
    const isRunnerPreconfigured =
      process.env.CLAUDE_RUNNER_PRECONFIGURED === "1";
    if (!isRunnerPreconfigured) {
      validateEnvironmentVariables();
    }
    if (!isRunnerPreconfigured || process.env.CLAUDE_SETTINGS) {
      await setupClaudeCodeSettings(process.env.CLAUDE_SETTINGS);
    }

    const { exitCode, executionFile } = await runClaude(
      promptPath,
      {
        allowedTools: process.env.ALLOWED_TOOLS,
        disallowedTools: process.env.DISALLOWED_TOOLS,
        maxTurns: process.env.MAX_TURNS,
        mcpConfig: process.env.MCP_CONFIG,
        systemPrompt: process.env.SYSTEM_PROMPT,
        appendSystemPrompt: process.env.APPEND_SYSTEM_PROMPT,
        claudeEnv: process.env.CLAUDE_ENV,
        fallbackModel: process.env.FALLBACK_MODEL,
        timeoutMinutes: process.env.TIMEOUT_MINUTES,
        model: process.env.CLAUDE_MODEL,
      },
      { env: envWithoutSecrets(), command: resolveClaudeCommand() },
    );
    messages = await readClaudeMessages(executionFile);

    if (exitCode !== 0) {
      throw new Error(`Claude exited with code ${exitCode}`);
    }

    pushResult = await pushChangesIfAny(provider, token);
    isSuccess = true;
  } catch (error) {
    errorDetails = errorMessage(error);
    console.error(errorDetails);
  }

  try {
    await provider.updateComment(
      commentId,
      formatTrackingComment({
        isSuccess,
        jobUrl: provider.getJobUrl(),
        errorDetails,
        executionDetails: extractExecutionDetails(messages),
        response: extractFinalMessage(messages),
        pushedBranch: pushResult?.branch,
        mergeRequestUrl: pushResult?.mergeRequestUrl,
      }),
    );
    console.log(`✅ Updated tracking comment ${commentId}`);
  } catch (error) {
    console.error("Failed to update tracking comment:", error);
    return 1;
  }

  return isSuccess ? 0 : 1;
}

if (import.meta.main) {
  run().then(
    (code) => process.exit(code),
    (error) => {
      console.error("Unexpected failure:", error);
      process.exit(1);
    },
  );
}
