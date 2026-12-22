/**
 * GitLab Context Parser
 *
 * Parses GitLab CI/CD environment variables to create a context object
 */

const DEFAULT_GIT_USER_NAME = "Claude[bot]";
const DEFAULT_GIT_USER_EMAIL = "claude-bot@noreply.invalid";

export interface ResourceIds {
  mrIid?: string;
  issueIid?: string;
}

/**
 * Resolve which MR / issue this run targets.
 *
 * Pipelines started by the webhook server set CLAUDE_RESOURCE_TYPE and
 * CLAUDE_RESOURCE_ID. Native merge-request pipelines set CI_MERGE_REQUEST_IID.
 */
export function resolveResourceIds(
  env: NodeJS.ProcessEnv = process.env,
): ResourceIds {
  const resourceType = env.CLAUDE_RESOURCE_TYPE;
  const resourceId = env.CLAUDE_RESOURCE_ID || undefined;

  if (resourceType === "merge_request" && resourceId) {
    return { mrIid: resourceId };
  }
  if (resourceType === "issue" && resourceId) {
    return { issueIid: resourceId };
  }
  if (env.CI_MERGE_REQUEST_IID) {
    return { mrIid: env.CI_MERGE_REQUEST_IID };
  }
  // Untyped CLAUDE_RESOURCE_ID is treated as an issue (legacy behaviour).
  return resourceId ? { issueIid: resourceId } : {};
}

export interface ParsedGitLabContext {
  projectId: string;
  mrIid?: string;
  issueIid?: string;
  host: string;
  pipelineUrl?: string;
  commitSha: string;
  commitBranch: string;
  userName: string;
  userEmail: string;
  /** Identity used for commits Claude makes */
  gitUserName: string;
  gitUserEmail: string;
  triggerSource?: string;
}

export function parseGitLabContext(
  opts: {
    projectId?: string;
    mrIid?: string;
    issueIid?: string;
    host?: string;
    pipelineUrl?: string;
  } = {},
): ParsedGitLabContext {
  // Use provided options or fall back to environment variables
  const projectId = opts.projectId ?? process.env.CI_PROJECT_ID;
  const hasExplicitResource =
    opts.mrIid !== undefined || opts.issueIid !== undefined;
  const { mrIid, issueIid } = hasExplicitResource
    ? { mrIid: opts.mrIid, issueIid: opts.issueIid }
    : resolveResourceIds();
  const host = opts.host ?? process.env.CI_SERVER_URL ?? "https://gitlab.com";
  const pipelineUrl = opts.pipelineUrl ?? process.env.CI_PIPELINE_URL;

  // Additional context from GitLab CI variables
  const commitSha = process.env.CI_COMMIT_SHA ?? "";
  const commitBranch = process.env.CI_COMMIT_REF_NAME ?? "";
  const userName =
    process.env.GITLAB_USER_NAME ?? process.env.CI_COMMIT_AUTHOR ?? "";
  const userEmail = process.env.GITLAB_USER_EMAIL ?? "";
  const triggerSource = process.env.CI_PIPELINE_SOURCE;
  const gitUserName = process.env.CLAUDE_GIT_USER_NAME || DEFAULT_GIT_USER_NAME;
  const gitUserEmail =
    process.env.CLAUDE_GIT_USER_EMAIL || DEFAULT_GIT_USER_EMAIL;

  if (!projectId) {
    throw new Error("GitLab project ID is required (CI_PROJECT_ID)");
  }

  return {
    projectId,
    mrIid,
    issueIid,
    host,
    pipelineUrl,
    commitSha,
    commitBranch,
    userName,
    userEmail,
    gitUserName,
    gitUserEmail,
    triggerSource,
  };
}

/**
 * Parse GitLab webhook payload for trigger detection
 */
export interface GitLabWebhookPayload {
  object_kind: "merge_request" | "note" | "issue";
  user?: {
    username: string;
    name: string;
  };
  object_attributes?: {
    title?: string;
    description?: string;
    note?: string;
    noteable_type?: string;
    action?: string;
    state?: string;
    iid?: number;
    source_branch?: string;
    target_branch?: string;
  };
  merge_request?: {
    iid: number;
    title: string;
    description?: string;
    state: string;
    source_branch?: string;
    target_branch?: string;
  };
  issue?: {
    iid: number;
    title: string;
    description?: string;
    state: string;
  };
  project?: {
    id: number;
    path_with_namespace: string;
  };
}

export function parseGitLabWebhookPayload(): GitLabWebhookPayload | null {
  const payload = process.env.GITLAB_WEBHOOK_PAYLOAD;
  if (!payload) {
    return null;
  }

  try {
    return JSON.parse(payload);
  } catch (error) {
    console.error("Failed to parse GitLab webhook payload:", error);
    return null;
  }
}
