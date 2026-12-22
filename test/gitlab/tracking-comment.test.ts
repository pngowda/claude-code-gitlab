import { describe, test, expect } from "bun:test";
import { formatTrackingComment } from "../../src/gitlab/tracking-comment";

const JOB_URL = "https://gitlab.example.com/g/p/-/jobs/1";

describe("formatTrackingComment", () => {
  test("success with response, MR link and footer", () => {
    const body = formatTrackingComment({
      isSuccess: true,
      jobUrl: JOB_URL,
      response: "Here is my answer",
      mergeRequestUrl: "https://gitlab.example.com/g/p/-/merge_requests/9",
      executionDetails: { costUsd: 0.5, durationMs: 1500 },
    });

    expect(body).toStartWith("✅ Claude's work is complete");
    expect(body).toContain(`[View job details](${JOB_URL})`);
    expect(body).toContain("🎯 Merge request with the changes:");
    expect(body).toContain("Here is my answer");
    expect(body).toContain("*Execution time: 1.50s | Estimated cost: $0.5000*");
  });

  test("failure with error details", () => {
    const body = formatTrackingComment({
      isSuccess: false,
      jobUrl: JOB_URL,
      errorDetails: "Claude exited with code 1",
    });

    expect(body).toStartWith("❌ Claude's work failed");
    expect(body).toContain("**Error:** `Claude exited with code 1`");
  });

  test("mentions pushed branch when no MR was created", () => {
    const body = formatTrackingComment({
      isSuccess: true,
      jobUrl: JOB_URL,
      pushedBranch: "feature",
    });

    expect(body).toContain("📝 Changes pushed to `feature`");
  });
});
