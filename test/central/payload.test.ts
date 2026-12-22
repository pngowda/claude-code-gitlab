import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import {
  isProjectAllowed,
  parseAllowlist,
  parseNotePointer,
  readTriggerPayload,
} from "../../src/central/payload";

const MR_NOTE_PAYLOAD = {
  object_kind: "note",
  project: { id: 10, path_with_namespace: "group/app" },
  user: { username: "alice" },
  object_attributes: {
    id: 555,
    note: "@claude please review",
    noteable_type: "MergeRequest",
  },
  merge_request: { iid: 4 },
};

describe("readTriggerPayload", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "payload-test-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test("reads the payload from a file path (GitLab file variable)", () => {
    const file = join(dir, "payload.json");
    writeFileSync(file, JSON.stringify(MR_NOTE_PAYLOAD));

    expect(readTriggerPayload({ TRIGGER_PAYLOAD: file })).toEqual(
      MR_NOTE_PAYLOAD,
    );
  });

  test("accepts raw JSON", () => {
    expect(readTriggerPayload({ TRIGGER_PAYLOAD: '{"a":1}' })).toEqual({
      a: 1,
    });
  });

  test("returns null when unset", () => {
    expect(readTriggerPayload({})).toBeNull();
  });

  test("throws on invalid JSON", () => {
    expect(() => readTriggerPayload({ TRIGGER_PAYLOAD: "{nope" })).toThrow(
      "TRIGGER_PAYLOAD is not valid JSON",
    );
  });
});

describe("parseNotePointer", () => {
  test("parses an MR comment", () => {
    expect(parseNotePointer(MR_NOTE_PAYLOAD)).toEqual({
      projectId: 10,
      noteId: 555,
      noteableType: "MergeRequest",
      resourceIid: 4,
      noteText: "@claude please review",
    });
  });

  test("parses an issue comment", () => {
    const pointer = parseNotePointer({
      ...MR_NOTE_PAYLOAD,
      object_attributes: {
        ...MR_NOTE_PAYLOAD.object_attributes,
        noteable_type: "Issue",
      },
      merge_request: undefined,
      issue: { iid: 9 },
    });

    expect(pointer?.noteableType).toBe("Issue");
    expect(pointer?.resourceIid).toBe(9);
  });

  test("ignores commit comments and other events", () => {
    expect(
      parseNotePointer({
        ...MR_NOTE_PAYLOAD,
        object_attributes: { id: 1, note: "@claude", noteable_type: "Commit" },
      }),
    ).toBeNull();
    expect(parseNotePointer({ object_kind: "push" })).toBeNull();
    expect(parseNotePointer(null)).toBeNull();
  });

  test("rejects payloads with missing or invalid ids", () => {
    expect(
      parseNotePointer({ ...MR_NOTE_PAYLOAD, project: { id: "10" } }),
    ).toBeNull();
    expect(
      parseNotePointer({ ...MR_NOTE_PAYLOAD, merge_request: {} }),
    ).toBeNull();
  });
});

describe("allowlist", () => {
  test("matches paths case-insensitively, comma or newline separated", () => {
    const allowlist = parseAllowlist("group/App,\n other/lib ");

    expect(isProjectAllowed(allowlist, "group/app")).toBe(true);
    expect(isProjectAllowed(allowlist, "OTHER/lib")).toBe(true);
    expect(isProjectAllowed(allowlist, "group/secret")).toBe(false);
  });

  test("* allows every project", () => {
    expect(isProjectAllowed(parseAllowlist("*"), "any/thing")).toBe(true);
  });

  test("empty allowlist allows nothing", () => {
    expect(isProjectAllowed(parseAllowlist(undefined), "group/app")).toBe(
      false,
    );
  });
});
