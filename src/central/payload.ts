/**
 * Reads the GitLab webhook payload delivered to a pipeline trigger.
 *
 * When a webhook calls `.../trigger/pipeline?token=…`, GitLab stores the request
 * body in the file-type CI variable TRIGGER_PAYLOAD. The payload is only a
 * pointer: anyone holding the trigger token can forge it, so every field used
 * for decisions is re-fetched from the API (see resolve.ts).
 */

import { existsSync, readFileSync } from "fs";

export type NoteableType = "MergeRequest" | "Issue";

export type NotePointer = {
  projectId: number;
  noteId: number;
  noteableType: NoteableType;
  resourceIid: number;
  /** Untrusted copy of the note, only used for a cheap pre-filter. */
  noteText: string;
};

/** TRIGGER_PAYLOAD is normally a file path; raw JSON is accepted for local runs. */
export function readTriggerPayload(
  env: NodeJS.ProcessEnv = process.env,
): unknown {
  const value = env.TRIGGER_PAYLOAD;
  if (!value) return null;

  const text = existsSync(value) ? readFileSync(value, "utf-8") : value;
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("TRIGGER_PAYLOAD is not valid JSON");
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object"
    ? (value as Record<string, unknown>)
    : null;
}

function asPositiveInt(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value > 0
    ? value
    : null;
}

/**
 * Extracts the identifiers of an MR/issue comment from a Note Hook payload.
 * Returns null for anything else (commit/snippet notes, other events).
 */
export function parseNotePointer(payload: unknown): NotePointer | null {
  const root = asRecord(payload);
  if (!root || root.object_kind !== "note") return null;

  const attributes = asRecord(root.object_attributes);
  const project = asRecord(root.project);
  const noteableType = attributes?.noteable_type;
  if (noteableType !== "MergeRequest" && noteableType !== "Issue") return null;

  const resource = asRecord(
    noteableType === "MergeRequest" ? root.merge_request : root.issue,
  );

  const projectId = asPositiveInt(project?.id);
  const noteId = asPositiveInt(attributes?.id);
  const resourceIid = asPositiveInt(resource?.iid);
  if (!projectId || !noteId || !resourceIid) return null;

  return {
    projectId,
    noteId,
    noteableType,
    resourceIid,
    noteText: typeof attributes?.note === "string" ? attributes.note : "",
  };
}

export type ProjectAllowlist = {
  allowsAll: boolean;
  paths: ReadonlySet<string>;
};

/** Comma/whitespace separated project paths; "*" allows every project. */
export function parseAllowlist(value: string | undefined): ProjectAllowlist {
  const entries = (value ?? "")
    .split(/[\s,]+/)
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry !== "");

  return {
    allowsAll: entries.includes("*"),
    paths: new Set(entries.filter((entry) => entry !== "*")),
  };
}

export function isProjectAllowed(
  allowlist: ProjectAllowlist,
  projectPath: string,
): boolean {
  return allowlist.allowsAll || allowlist.paths.has(projectPath.toLowerCase());
}
