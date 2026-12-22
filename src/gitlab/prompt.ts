/**
 * Builds the prompt given to Claude from GitLab MR / issue data.
 */

import type { GitLabIssueData, GitLabMRData } from "./data/fetcher";
import type { GitLabWebhookPayload } from "./context";

type Discussion = GitLabMRData["discussions"][number];
type Change = GitLabMRData["changes"][number];

export type ProjectContextData = {
  projectId: string;
  host: string;
  userName: string;
};

export type PromptInput =
  | { kind: "merge_request"; data: GitLabMRData }
  | { kind: "issue"; data: GitLabIssueData }
  | { kind: "project"; data: ProjectContextData };

export type PromptOptions = {
  triggerComment: string;
  directPrompt: string;
};

function describeChange(change: Change): string {
  if (change.new_file) return "📄 New File";
  if (change.deleted_file) return "🗑️ Deleted File";
  if (change.renamed_file) return "📝 Renamed File";
  return "✏️ Modified File";
}

function formatChanges(changes: Change[]): string {
  if (changes.length === 0) return "No changes available";
  return changes
    .map(
      (change) => `### ${describeChange(change)}: \`${change.new_path}\`

\`\`\`diff
${change.diff}
\`\`\``,
    )
    .join("\n\n");
}

function formatDiscussions(discussions: Discussion[]): string {
  if (discussions.length === 0) return "No existing comments";
  return discussions
    .map((discussion) =>
      discussion.notes
        .map(
          (note) => `**${note.author.name}** (${note.created_at}):
${note.body}`,
        )
        .join("\n\n"),
    )
    .join("\n---\n");
}

function formatTask(options: PromptOptions, fallback: string): string {
  const mention = options.triggerComment
    ? `The user mentioned you with:\n<user_request>\n${options.triggerComment}\n</user_request>\n\n`
    : "";
  return `${mention}${options.directPrompt || fallback}`;
}

function mergeRequestPrompt(
  data: GitLabMRData,
  options: PromptOptions,
): string {
  return `You are Claude, an AI assistant helping with GitLab merge requests.

## Merge Request Context

**Title:** ${data.title}
**Description:** ${data.description || "No description provided"}
**Source Branch:** ${data.sourceBranch} → **Target Branch:** ${data.targetBranch}
**State:** ${data.state}
**Author:** ${data.author.name} (@${data.author.username})
**Web URL:** ${data.webUrl}

## Code Changes

${formatChanges(data.changes)}

## Existing Comments/Discussions

${formatDiscussions(data.discussions)}

## Your Task

${formatTask(options, "Please analyze this merge request and provide feedback on code quality, potential issues, and suggestions for improvement.")}

When providing feedback, be specific and reference exact line numbers and file paths.
If you change files, the changes will be committed and pushed to the merge request's source branch.`;
}

function issuePrompt(data: GitLabIssueData, options: PromptOptions): string {
  return `You are Claude, an AI assistant helping with GitLab issues.

## Issue Context

**Title:** ${data.title}
**Description:** ${data.description || "No description provided"}
**State:** ${data.state}
**Author:** ${data.author.name} (@${data.author.username})
**Web URL:** ${data.webUrl}
**Labels:** ${data.labels.length > 0 ? data.labels.join(", ") : "None"}

## Existing Comments/Discussions

${formatDiscussions(data.discussions)}

## Your Task

${formatTask(options, "Please analyze this issue and help with the requested task.")}

When providing assistance, be specific and reference the issue context.
If you change files, the changes will be committed to a new branch and a merge request will be opened.`;
}

function projectPrompt(
  data: ProjectContextData,
  options: PromptOptions,
): string {
  return `You are Claude, an AI assistant helping with GitLab projects.

## Project Context

**Project ID:** ${data.projectId || "Unknown"}
**Host:** ${data.host || "Unknown"}
**User:** ${data.userName || "Unknown"}

## Your Task

${formatTask(options, "Please help with the requested task.")}`;
}

export function buildPrompt(
  input: PromptInput,
  options: PromptOptions,
): string {
  switch (input.kind) {
    case "merge_request":
      return mergeRequestPrompt(input.data, options);
    case "issue":
      return issuePrompt(input.data, options);
    case "project":
      return projectPrompt(input.data, options);
  }
}

/** Extracts the text that mentioned Claude from a webhook payload. */
export function extractTriggerComment(
  payload: GitLabWebhookPayload | null,
): string {
  if (!payload) return "";
  switch (payload.object_kind) {
    case "note":
      return payload.object_attributes?.note || "";
    case "issue":
      return payload.object_attributes?.description || "";
    case "merge_request":
      return (
        payload.merge_request?.description ||
        payload.object_attributes?.description ||
        ""
      );
    default:
      return "";
  }
}
