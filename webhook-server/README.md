# claude-code-gitlab webhook server

Small Hono service that receives GitLab **Comments** webhooks and, when a
comment mentions the trigger phrase, starts a pipeline in the commented project with the
variables the `claude` CI job expects.

For each matching comment it:

1. verifies the `X-Gitlab-Token` header against `WEBHOOK_SECRET` (constant-time compare);
2. rate-limits per author + project + MR/issue (Redis sliding window; fails open if Redis is down);
3. picks the branch:
   - merge request → the MR's source branch,
   - issue → creates `claude/issue-<iid>-<title>-<timestamp>` from the default branch
     (Claude never runs on the default branch; if branch creation fails the request fails);
4. calls `POST /projects/:id/pipeline` with `CLAUDE_TRIGGER=true`, `CLAUDE_RESOURCE_TYPE`,
   `CLAUDE_RESOURCE_ID`, `CLAUDE_AUTHOR`, `CLAUDE_BRANCH`, `CLAUDE_NOTE`, `DIRECT_PROMPT`,
   `TRIGGER_PHRASE` and a trimmed `GITLAB_WEBHOOK_PAYLOAD`.

Permission checks (Developer role, human user) happen in the CI job, against the GitLab API.

## Run

```bash
cp .env.example .env          # GITLAB_URL, GITLAB_TOKEN, WEBHOOK_SECRET
docker compose up -d --build  # webhook on :3000 + redis
```

Without Docker:

```bash
bun install
bun run start                 # or: bun run dev (watch mode)
```

Expose it to your GitLab instance through your reverse proxy. On self-hosted GitLab, if the
webhook targets an internal address an admin may need to allow it under
_Admin → Settings → Network → Outbound requests_.

## GitLab webhook

In each target project (or once per group, on Premium): _Settings → Webhooks_

- URL: `https://<host>/webhook`
- Secret token: `WEBHOOK_SECRET`
- Trigger: **Comments**

## Environment

| Variable               | Required | Default                  | Purpose                                                        |
| ---------------------- | -------- | ------------------------ | -------------------------------------------------------------- |
| `GITLAB_URL`           |          | `https://gitlab.com`     | GitLab base URL                                                |
| `GITLAB_TOKEN`         | ✓        |                          | Token (scope `api`) to create pipelines and branches           |
| `WEBHOOK_SECRET`       | ✓        |                          | Shared secret configured on the webhook                        |
| `PORT`                 |          | `3000`                   | Listen port                                                    |
| `TRIGGER_PHRASE`       |          | `@claude`                | Mention that triggers Claude                                   |
| `REDIS_URL`            |          | `redis://localhost:6379` | Rate-limit store                                               |
| `RATE_LIMIT_MAX`       |          | `3`                      | Triggers per author per MR/issue per window                    |
| `RATE_LIMIT_WINDOW`    |          | `900`                    | Window in seconds                                              |
| `CANCEL_OLD_PIPELINES` |          | `false`                  | Cancel older pending Claude pipelines on the same ref          |
| `ADMIN_TOKEN`          |          |                          | Enables `GET /admin/disable` and `/admin/enable` (Bearer auth) |
| `LOG_LEVEL`            |          | `info`                   | `debug` \| `info` \| `warn` \| `error`                         |

## Endpoints

- `POST /webhook` – GitLab webhook receiver
- `GET /health` – liveness check
- `GET /admin/disable`, `GET /admin/enable` – pause/resume triggering (only if `ADMIN_TOKEN` is set)
