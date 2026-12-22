/**
 * Formats the final state of Claude's tracking comment.
 */

import type { ExecutionDetails } from "../claude/output";

const MS_PER_SECOND = 1000;

export type TrackingCommentInput = {
  isSuccess: boolean;
  jobUrl: string;
  errorDetails?: string;
  executionDetails?: ExecutionDetails | null;
  response?: string;
  pushedBranch?: string | null;
  mergeRequestUrl?: string | null;
};

function formatFooter(details: ExecutionDetails): string {
  const durationSec = ((details.durationMs ?? 0) / MS_PER_SECOND).toFixed(2);
  const cost = (details.costUsd ?? 0).toFixed(4);
  return `*Execution time: ${durationSec}s | Estimated cost: $${cost}*`;
}

export function formatTrackingComment(input: TrackingCommentInput): string {
  const status = input.isSuccess
    ? "✅ Claude's work is complete"
    : "❌ Claude's work failed";

  const sections = [`${status}\n\n[View job details](${input.jobUrl})`];

  if (input.errorDetails) {
    sections.push(`**Error:** \`${input.errorDetails}\``);
  }
  if (input.mergeRequestUrl) {
    sections.push(
      `🎯 Merge request with the changes: ${input.mergeRequestUrl}`,
    );
  } else if (input.pushedBranch) {
    sections.push(`📝 Changes pushed to \`${input.pushedBranch}\``);
  }
  if (input.response) {
    sections.push(`---\n\n${input.response}`);
  }
  if (input.executionDetails) {
    sections.push(`---\n${formatFooter(input.executionDetails)}`);
  }

  return sections.join("\n\n");
}
