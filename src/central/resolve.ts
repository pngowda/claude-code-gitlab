/**
 * Turns an (untrusted) note pointer into a verified run description by
 * re-reading project, note, author and MR/issue from the GitLab API.
 */

import {
  extractDirectPrompt,
  mentionsTrigger,
} from "../gitlab/validation/trigger";
import {
  isProjectAllowed,
  type NotePointer,
  type ProjectAllowlist,
} from "./payload";

const DEVELOPER_ACCESS_LEVEL = 30;
const MAX_BRANCH_SLUG_LENGTH = 40;

export type ProjectInfo = {
  id: number;
  path_with_namespace: string;
  default_branch: string;
  http_url_to_repo: string;
};

export type NoteInfo = {
  id: number;
  body: string;
  system: boolean;
  author: { username: string };
};

export type MergeRequestInfo = {
  iid: number;
  state: string;
  source_branch: string;
  source_project_id: number;
};

export type IssueInfo = {
  iid: number;
  title: string;
  state: string;
};

/** The subset of the GitLab API central mode needs (faked in tests). */
export interface CentralApi {
  getProject(projectId: number): Promise<ProjectInfo>;
  getNote(pointer: NotePointer): Promise<NoteInfo>;
  getMergeRequest(projectId: number, iid: number): Promise<MergeRequestInfo>;
  getIssue(projectId: number, iid: number): Promise<IssueInfo>;
  /** Effective (incl. inherited) access level, or 0 if not a member. */
  getAccessLevel(projectId: number, username: string): Promise<number>;
  getCurrentUsername(): Promise<string>;
  createBranch(projectId: number, branch: string, ref: string): Promise<void>;
}

export type TargetRun = {
  project: ProjectInfo;
  resourceType: "merge_request" | "issue";
  resourceIid: number;
  branch: string;
  author: string;
  noteBody: string;
  noteableType: NotePointer["noteableType"];
  directPrompt: string;
};

export type ResolveResult =
  | { status: "skip"; reason: string }
  | { status: "run"; run: TargetRun };

export type ResolveOptions = {
  triggerPhrase: string;
  allowlist: ProjectAllowlist;
  now?: () => number;
};

export function sanitizeBranchSlug(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .substring(0, MAX_BRANCH_SLUG_LENGTH)
    .replace(/-+$/g, "");
}

const skip = (reason: string): ResolveResult => ({ status: "skip", reason });

async function resolveBranch(
  api: CentralApi,
  project: ProjectInfo,
  pointer: NotePointer,
  now: () => number,
): Promise<{ branch: string } | { skipReason: string }> {
  if (pointer.noteableType === "MergeRequest") {
    const mr = await api.getMergeRequest(project.id, pointer.resourceIid);
    if (mr.state !== "opened") {
      return { skipReason: `MR !${mr.iid} is ${mr.state}` };
    }
    if (mr.source_project_id !== project.id) {
      return { skipReason: "MRs from forks are not supported" };
    }
    return { branch: mr.source_branch };
  }

  const issue = await api.getIssue(project.id, pointer.resourceIid);
  if (issue.state !== "opened") {
    return { skipReason: `issue #${issue.iid} is ${issue.state}` };
  }
  const slug = sanitizeBranchSlug(issue.title);
  const branch = `claude/issue-${issue.iid}${slug ? `-${slug}` : ""}-${now()}`;
  await api.createBranch(project.id, branch, project.default_branch);
  return { branch };
}

export async function resolveTargetRun(
  api: CentralApi,
  pointer: NotePointer,
  options: ResolveOptions,
): Promise<ResolveResult> {
  const { triggerPhrase, allowlist } = options;

  if (!mentionsTrigger(pointer.noteText, triggerPhrase)) {
    return skip(`comment does not mention ${triggerPhrase}`);
  }

  const project = await api.getProject(pointer.projectId);
  if (!isProjectAllowed(allowlist, project.path_with_namespace)) {
    return skip(
      `project ${project.path_with_namespace} is not in CLAUDE_ALLOWED_PROJECTS`,
    );
  }

  // Re-read the note: the payload text and author may be forged.
  const note = await api.getNote(pointer);
  if (note.system) return skip("system note");
  if (!mentionsTrigger(note.body, triggerPhrase)) {
    return skip(`comment does not mention ${triggerPhrase}`);
  }

  const author = note.author.username;
  if (author === (await api.getCurrentUsername())) {
    return skip("comment was written by the bot itself");
  }

  const accessLevel = await api.getAccessLevel(project.id, author);
  if (accessLevel < DEVELOPER_ACCESS_LEVEL) {
    return skip(`${author} needs at least Developer access`);
  }

  const branchResult = await resolveBranch(
    api,
    project,
    pointer,
    options.now ?? Date.now,
  );
  if ("skipReason" in branchResult) return skip(branchResult.skipReason);

  return {
    status: "run",
    run: {
      project,
      resourceType:
        pointer.noteableType === "MergeRequest" ? "merge_request" : "issue",
      resourceIid: pointer.resourceIid,
      branch: branchResult.branch,
      author,
      noteBody: note.body,
      noteableType: pointer.noteableType,
      directPrompt: extractDirectPrompt(note.body, triggerPhrase),
    },
  };
}

/** Variables that make the shared entrypoint act on the target project. */
export function buildRunEnv(
  run: TargetRun,
  triggerPhrase: string,
): Record<string, string> {
  const minimalPayload = {
    object_kind: "note",
    user: { username: run.author },
    project: {
      id: run.project.id,
      path_with_namespace: run.project.path_with_namespace,
    },
    object_attributes: {
      note: run.noteBody,
      noteable_type: run.noteableType,
    },
  };

  return {
    CI_PROJECT_ID: String(run.project.id),
    CI_PROJECT_PATH: run.project.path_with_namespace,
    CI_DEFAULT_BRANCH: run.project.default_branch,
    CLAUDE_TRIGGER: "true",
    CLAUDE_RESOURCE_TYPE: run.resourceType,
    CLAUDE_RESOURCE_ID: String(run.resourceIid),
    CLAUDE_AUTHOR: run.author,
    CLAUDE_BRANCH: run.branch,
    CLAUDE_NOTE: run.noteBody,
    DIRECT_PROMPT: run.directPrompt,
    TRIGGER_PHRASE: triggerPhrase,
    GITLAB_WEBHOOK_PAYLOAD: JSON.stringify(minimalPayload),
  };
}

/**
 * Variables describing the central project / trigger that must not leak into
 * the run for the target project.
 */
export const CENTRAL_ONLY_ENV_VARS = [
  "TRIGGER_PAYLOAD",
  "CI_MERGE_REQUEST_IID",
  "CI_MERGE_REQUEST_SOURCE_BRANCH_NAME",
  "CI_PIPELINE_URL",
] as const;
