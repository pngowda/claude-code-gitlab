# Verifying that comment webhooks can start the central pipeline

Option 2 relies on a project webhook (**Comments** events) calling the pipeline trigger
endpoint directly. GitLab's [pipeline trigger docs](https://docs.gitlab.com/ci/triggers/)
describe this pattern for **push and tag events** and for `TRIGGER_PAYLOAD`; they do not
mention comment (note) events. It works in practice only if your GitLab version accepts the
comment payload at that endpoint, so verify it once per instance before onboarding projects.

## 1. Check the delivery

1. Add the webhook to a throwaway project (see [OPTION2-CENTRAL.md](OPTION2-CENTRAL.md)),
   with only **Comments** enabled.
2. Comment `@claude hello` on an issue or merge request.
3. In the target project open **Settings → Webhooks → Edit → Recent events**.
   - `201`: GitLab created the pipeline. Continue with step 2.
   - `4xx`/`5xx`: open the response body. Typical causes: wrong project ID or ref, invalid
     trigger token, outbound requests to the local network blocked (admin setting), or the
     payload being rejected. If comment events are rejected on your version, use Option 1.

## 2. Check the pipeline

In the central project, **Build → Pipelines** should show a pipeline with source `trigger`.
Open the `claude-central` job:

- the log should show the trigger payload being parsed and the allow-list and role checks;
- "Skipping: …" lines explain every silent skip (not allow-listed, below Developer, closed
  or fork MR, no trigger phrase);
- a "🤖 Claude is working on this..." comment should appear on the MR or issue.

## 3. Without a runner or Claude (dry run of delivery only)

Replay a comment event against the trigger endpoint to see whether the pipeline is created.
Use a throwaway token and project, and keep the URL secret:

```bash
curl -sS -X POST \
  -H "Content-Type: application/json" \
  -d '{"object_kind":"note","event_type":"note","object_attributes":{"noteable_type":"MergeRequest","note":"@claude hello"}}' \
  "https://gitlab.example.com/api/v4/projects/<CLAUDE_GITLAB_ID>/ref/main/trigger/pipeline?token=<TRIGGER_TOKEN>"
```

A JSON response with a pipeline `id` and `"source": "trigger"` means the endpoint accepts
a comment-shaped body. The job will then skip it (the real comment cannot be found through
the API), which is the expected outcome.

## 4. Record the result

Note the GitLab version and whether the delivery worked (GitLab.com, self-managed, version)
in your own runbook. If it does not work on your instance, use Option 1
([OPTION1-WEBHOOK-SERVER.md](OPTION1-WEBHOOK-SERVER.md)).
