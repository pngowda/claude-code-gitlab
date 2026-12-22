import { describe, test, expect } from "bun:test";
import { spawnSync } from "child_process";
import { join } from "path";

const ENTRYPOINT = join(
  import.meta.dir,
  "..",
  "..",
  "src",
  "entrypoints",
  "central_entrypoint.ts",
);

const NOTE_PAYLOAD = JSON.stringify({
  object_kind: "note",
  project: { id: 10 },
  object_attributes: {
    id: 1,
    note: "@claude help",
    noteable_type: "MergeRequest",
  },
  merge_request: { iid: 2 },
});

function runEntrypoint(env: Record<string, string>) {
  const { CLAUDE_ALLOWED_PROJECTS: _ignored, ...baseEnv } = process.env;
  return spawnSync(process.execPath, ["run", ENTRYPOINT], {
    encoding: "utf-8",
    env: { ...baseEnv, ...env },
  });
}

describe("central_entrypoint (no network paths)", () => {
  test("exits 0 for payloads that are not MR/issue comments", () => {
    const result = runEntrypoint({
      TRIGGER_PAYLOAD: '{"object_kind":"push"}',
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("payload is not an MR or issue comment");
  });

  test("fails when CLAUDE_ALLOWED_PROJECTS is not configured", () => {
    const result = runEntrypoint({ TRIGGER_PAYLOAD: NOTE_PAYLOAD });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("CLAUDE_ALLOWED_PROJECTS is required");
  });

  test("fails when no GitLab token is configured", () => {
    const result = runEntrypoint({
      TRIGGER_PAYLOAD: NOTE_PAYLOAD,
      CLAUDE_ALLOWED_PROJECTS: "*",
      CLAUDE_CODE_GL_ACCESS_TOKEN: "",
      GITLAB_TOKEN: "",
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("GitLab authentication required");
  });
});
