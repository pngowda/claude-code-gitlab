/**
 * Prepare phase: validate the trigger and the actor, post the tracking
 * comment and write Claude's prompt file.
 *
 * Git push credentials are configured later, only after Claude has finished,
 * so the token is never present in .git/config while Claude runs.
 */

import { writeFile } from "fs/promises";
import { createProvider, getToken } from "../providers/provider-factory";
import type { GitLabProvider } from "../providers/gitlab-provider";
import { parseGitLabWebhookPayload } from "../gitlab/context";
import { buildPrompt, extractTriggerComment } from "../gitlab/prompt";
import { getClaudePromptPath } from "../utils/temp-directory";

const DEFAULT_TRIGGER_PHRASE = "@claude";

export const TRACKING_COMMENT_HEADER = "🤖 Claude is working on this...";

export type PrepareResult =
  | { status: "skipped"; reason: string }
  | {
      status: "ready";
      provider: GitLabProvider;
      token: string;
      commentId: number;
      promptPath: string;
    };

export class PrepareError extends Error {
  constructor(
    message: string,
    readonly provider: GitLabProvider | null,
    readonly commentId: number | null,
  ) {
    super(message);
    this.name = "PrepareError";
  }
}

function trackingCommentBody(jobUrl: string): string {
  return `${TRACKING_COMMENT_HEADER}

[View job details](${jobUrl})

---
- [ ] Setting up workspace
- [ ] Analyzing request
- [ ] Implementing changes`;
}

async function verifyActor(
  provider: GitLabProvider,
  actor: string,
  isDirectPrompt: boolean,
): Promise<void> {
  const hasWriteAccess = await provider.hasWritePermission(actor);
  if (!hasWriteAccess) {
    throw new Error(
      `User '${actor || "(unknown)"}' needs at least Developer access to trigger Claude`,
    );
  }

  if (isDirectPrompt) return;
  const isHuman = await provider.isHumanActor(actor);
  if (!isHuman) {
    throw new Error(`User '${actor}' is not an active human user`);
  }
}

export async function prepare(): Promise<PrepareResult> {
  const token = getToken();
  const triggerPhrase = process.env.TRIGGER_PHRASE || DEFAULT_TRIGGER_PHRASE;
  const directPrompt = process.env.DIRECT_PROMPT || "";

  const provider = createProvider({ token, triggerPhrase, directPrompt });
  const context = provider.getContext();

  const containsTrigger = await provider.checkTrigger(
    triggerPhrase,
    directPrompt,
  );
  if (!containsTrigger) {
    return { status: "skipped", reason: "No trigger found" };
  }

  // Claude's own replies may quote the trigger phrase; never answer ourselves.
  if (
    context.actor &&
    context.actor === (await provider.getCurrentUsername())
  ) {
    return { status: "skipped", reason: "Comment was written by the bot" };
  }

  // Before a tracking comment exists, failures can only be logged.
  try {
    await verifyActor(provider, context.actor, Boolean(directPrompt));
  } catch (error) {
    throw new PrepareError(
      error instanceof Error ? error.message : String(error),
      provider,
      null,
    );
  }

  const commentId = await provider.createComment(
    trackingCommentBody(provider.getJobUrl()),
  );
  console.log(`Created tracking comment ${commentId}`);

  try {
    const promptInput = await provider.fetchContextData();
    const prompt = buildPrompt(promptInput, {
      triggerComment: extractTriggerComment(parseGitLabWebhookPayload()),
      directPrompt,
    });

    const promptPath = getClaudePromptPath();
    await writeFile(promptPath, prompt);
    console.log(`Wrote prompt (${prompt.length} chars) to ${promptPath}`);

    return { status: "ready", provider, token, commentId, promptPath };
  } catch (error) {
    throw new PrepareError(
      error instanceof Error ? error.message : String(error),
      provider,
      commentId,
    );
  }
}
