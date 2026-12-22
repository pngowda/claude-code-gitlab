/**
 * Helpers for reading Claude Code `--output-format stream-json` output.
 */

export type ClaudeMessage = {
  type?: string;
  result?: unknown;
  message?: { content?: Array<{ type?: string; text?: string }> };
  cost_usd?: number;
  total_cost_usd?: number;
  duration_ms?: number;
};

export type ExecutionDetails = {
  costUsd?: number;
  durationMs?: number;
};

/** Parses newline-delimited JSON, skipping lines that are not JSON. */
export function parseJsonLines(text: string): ClaudeMessage[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .flatMap((line) => {
      try {
        return [JSON.parse(line) as ClaudeMessage];
      } catch {
        return [];
      }
    });
}

/** Accepts either a JSON array (execution file) or JSONL (raw stream). */
export function parseExecutionOutput(text: string): ClaudeMessage[] {
  const trimmed = text.trim();
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed as ClaudeMessage[];
    } catch {
      // fall through to JSONL parsing
    }
  }
  return parseJsonLines(trimmed);
}

function assistantText(message: ClaudeMessage): string {
  return (message.message?.content ?? [])
    .filter((part) => part.type === "text" && part.text)
    .map((part) => part.text)
    .join("\n")
    .trim();
}

/**
 * Returns Claude's final answer: the `result` message if present,
 * otherwise the text of the last assistant message.
 */
export function extractFinalMessage(messages: ClaudeMessage[]): string {
  const result = messages.find(
    (m) => m.type === "result" && typeof m.result === "string" && m.result,
  );
  if (result) return result.result as string;

  const lastAssistantText = messages
    .filter((m) => m.type === "assistant")
    .map(assistantText)
    .filter((text) => text !== "")
    .at(-1);

  return lastAssistantText ?? "";
}

export function extractExecutionDetails(
  messages: ClaudeMessage[],
): ExecutionDetails | null {
  const result = messages.find((m) => m.type === "result");
  if (!result) return null;

  return {
    costUsd: result.total_cost_usd ?? result.cost_usd,
    durationMs: result.duration_ms,
  };
}
