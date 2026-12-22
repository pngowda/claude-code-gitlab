/**
 * Runs the Claude Code CLI non-interactively and records its stream-json output.
 */

import { spawn } from "child_process";
import { createReadStream } from "fs";
import { stat, writeFile } from "fs/promises";
import { getClaudeExecutionOutputPath } from "../utils/temp-directory";
import { parseJsonLines } from "./output";

const BASE_ARGS = ["-p", "--verbose", "--output-format", "stream-json"];
const DEFAULT_TIMEOUT_MINUTES = 30;
const KILL_GRACE_PERIOD_MS = 5000;
const TIMEOUT_EXIT_CODE = 124;
const MS_PER_MINUTE = 60 * 1000;

export type ClaudeOptions = {
  allowedTools?: string;
  disallowedTools?: string;
  maxTurns?: string;
  mcpConfig?: string;
  systemPrompt?: string;
  appendSystemPrompt?: string;
  claudeEnv?: string;
  fallbackModel?: string;
  timeoutMinutes?: string;
  model?: string;
};

type PreparedConfig = {
  claudeArgs: string[];
  promptPath: string;
  env: Record<string, string>;
};

export type ClaudeRunResult = {
  exitCode: number;
  executionFile: string;
};

function parsePositiveInt(name: string, value: string): number {
  const parsed = parseInt(value, 10);
  if (isNaN(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive number, got: ${value}`);
  }
  return parsed;
}

/**
 * Parses "KEY: VALUE" lines (blank lines and # comments ignored).
 */
function parseCustomEnvVars(claudeEnv?: string): Record<string, string> {
  if (!claudeEnv || claudeEnv.trim() === "") {
    return {};
  }

  const entries = claudeEnv
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"))
    .map((line) => {
      const colonIndex = line.indexOf(":");
      if (colonIndex === -1) return null;
      const key = line.substring(0, colonIndex).trim();
      const value = line.substring(colonIndex + 1).trim();
      return key ? ([key, value] as const) : null;
    })
    .filter((entry): entry is readonly [string, string] => entry !== null);

  return Object.fromEntries(entries);
}

export function prepareRunConfig(
  promptPath: string,
  options: ClaudeOptions,
): PreparedConfig {
  if (options.maxTurns) {
    parsePositiveInt("maxTurns", options.maxTurns);
  }

  const optionalArgs: Array<[string, string | undefined]> = [
    ["--allowedTools", options.allowedTools],
    ["--disallowedTools", options.disallowedTools],
    ["--max-turns", options.maxTurns],
    ["--mcp-config", options.mcpConfig],
    ["--system-prompt", options.systemPrompt],
    ["--append-system-prompt", options.appendSystemPrompt],
    ["--fallback-model", options.fallbackModel],
    ["--model", options.model],
  ];

  if (options.timeoutMinutes) {
    parsePositiveInt("timeoutMinutes", options.timeoutMinutes);
  }

  const claudeArgs = [
    ...BASE_ARGS,
    ...optionalArgs.flatMap(([flag, value]) => (value ? [flag, value] : [])),
  ];

  return {
    claudeArgs,
    promptPath,
    env: parseCustomEnvVars(options.claudeEnv),
  };
}

function resolveTimeoutMs(options: ClaudeOptions): number {
  const minutes = options.timeoutMinutes
    ? parsePositiveInt("timeoutMinutes", options.timeoutMinutes)
    : DEFAULT_TIMEOUT_MINUTES;
  return minutes * MS_PER_MINUTE;
}

/** Pretty-prints each complete JSON line to the job log. */
function echoToLog(chunk: string): void {
  for (const line of chunk.split("\n")) {
    if (line.trim() === "") continue;
    try {
      process.stdout.write(JSON.stringify(JSON.parse(line), null, 2) + "\n");
    } catch {
      process.stdout.write(line + "\n");
    }
  }
}

export type RunEnvironment = {
  /** Environment for the Claude process; pass a copy without secrets. */
  env?: NodeJS.ProcessEnv;
  /** Command used to start Claude (overridable for tests). */
  command?: readonly [string, ...string[]];
};

const DEFAULT_COMMAND = ["claude"] as const;

export async function runClaude(
  promptPath: string,
  options: ClaudeOptions,
  runEnv: RunEnvironment = {},
): Promise<ClaudeRunResult> {
  const baseEnv = runEnv.env ?? process.env;
  const [executable, ...commandArgs] = runEnv.command ?? DEFAULT_COMMAND;
  const config = prepareRunConfig(promptPath, options);
  const timeoutMs = resolveTimeoutMs(options);
  const executionFile = getClaudeExecutionOutputPath();

  const promptStats = await stat(config.promptPath);
  console.log(
    `Running Claude with prompt ${config.promptPath} (${promptStats.size} bytes)`,
  );
  const customEnvKeys = Object.keys(config.env);
  if (customEnvKeys.length > 0) {
    console.log(`Custom environment variables: ${customEnvKeys.join(", ")}`);
  }

  const claudeProcess = spawn(
    executable,
    [...commandArgs, ...config.claudeArgs],
    {
      stdio: ["pipe", "pipe", "inherit"],
      env: { ...baseEnv, ...config.env },
    },
  );

  const promptStream = createReadStream(config.promptPath);
  promptStream.on("error", (error) => {
    console.error("Error reading prompt file:", error);
    claudeProcess.kill("SIGTERM");
  });
  promptStream.pipe(claudeProcess.stdin);

  let output = "";
  let pending = "";
  claudeProcess.stdout.on("data", (data: Buffer) => {
    const text = data.toString();
    output += text;
    // Only echo complete lines so JSON objects split across chunks still parse.
    const combined = pending + text;
    const lastNewline = combined.lastIndexOf("\n");
    if (lastNewline === -1) {
      pending = combined;
      return;
    }
    echoToLog(combined.substring(0, lastNewline));
    pending = combined.substring(lastNewline + 1);
  });

  const exitCode = await new Promise<number>((resolve) => {
    let isSettled = false;
    const settle = (code: number) => {
      if (isSettled) return;
      isSettled = true;
      clearTimeout(timeoutId);
      resolve(code);
    };

    const timeoutId = setTimeout(() => {
      console.error(`Claude timed out after ${timeoutMs / 1000} seconds`);
      claudeProcess.kill("SIGTERM");
      setTimeout(() => claudeProcess.kill("SIGKILL"), KILL_GRACE_PERIOD_MS);
      settle(TIMEOUT_EXIT_CODE);
    }, timeoutMs);

    claudeProcess.on("close", (code) => settle(code ?? 1));
    claudeProcess.on("error", (error) => {
      console.error("Failed to start Claude (is it installed?):", error);
      settle(1);
    });
  });

  if (pending) echoToLog(pending);

  if (output) {
    try {
      await writeFile(
        executionFile,
        JSON.stringify(parseJsonLines(output), null, 2),
      );
      console.log(`Execution log saved to ${executionFile}`);
    } catch (error) {
      console.error(`Failed to write execution log: ${error}`);
    }
  }

  return { exitCode, executionFile };
}
