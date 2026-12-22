# Option 1 – Webhook server

A small always-on service (`webhook-server/`) receives comment webhooks and starts a
pipeline **in the project that was commented on**. That project's `claude` job (included
from `templates/claude-webhook.gitlab-ci.yml`) runs Claude on its own checkout.

```
comment "@claude …" on MR !4 in my-group/app
  │  app's Comments webhook (secret token)
  ▼
webhook-server  ── checks secret, rate-limits per user, creates a branch for issues
  │  POST /projects/<app id>/pipeline  ref = MR source branch / new issue branch
  ▼
pipeline in my-group/app → job `claude` (app's runners, app's CI variables)
  clones my-group/claude-code-gitlab into /tmp, installs the Claude CLI,
  runs the shared entrypoint on app's checkout
```

Needs a host that is always on and reachable from GitLab (any Docker host, small VM,
Kubernetes) – see [webhook-server/README.md](../webhook-server/README.md).

## Setup

### 1. Host this repository

Push it to your GitLab, e.g. `my-group/claude-code-gitlab`.

### 2. Bot token

Bot user token or group access token, scopes `api` + `write_repository`, **Developer**
role in every target project. Used by the webhook server and the CI job.

### 3. Deploy the webhook server

```bash
cd webhook-server
cp .env.example .env      # GITLAB_URL, GITLAB_TOKEN, WEBHOOK_SECRET
docker compose up -d --build
```

Listens on port 3000 (`POST /webhook`, `GET /health`); put it behind your reverse proxy.

### 4. Onboard a project

1. **CI template** in the project's `.gitlab-ci.yml` (on the default branch, and merged
   into open MR branches – GitLab reads the CI config from the branch the pipeline runs on):

   ```yaml
   include:
     - project: "my-group/claude-code-gitlab"
       ref: main
       file: "/templates/claude-webhook.gitlab-ci.yml"

   variables:
     CLAUDE_GITLAB_PROJECT: "my-group/claude-code-gitlab"
   ```

   Other jobs also run in Claude's pipelines unless they have
   `- if: $CLAUDE_TRIGGER == "true"` / `when: never`.

2. **CI/CD variables** (masked, **not** protected – Claude runs on feature branches;
   group-level variables work too):

   | Variable                      | Value                                                                                                      |
   | ----------------------------- | ---------------------------------------------------------------------------------------------------------- |
   | `CLAUDE_CODE_GL_ACCESS_TOKEN` | bot token                                                                                                  |
   | `ANTHROPIC_API_KEY`           | or `CLAUDE_CODE_OAUTH_TOKEN`, or `ANTHROPIC_AUTH_TOKEN` + `ANTHROPIC_BASE_URL`, or Bedrock/Vertex settings |

3. **Job token access** – in `my-group/claude-code-gitlab`: _Settings → CI/CD → Job token
   permissions_, add the target project (or make the repository internal).

4. **Webhook** – _Settings → Webhooks_: URL `https://<webhook-server>/webhook`, secret
   token = `WEBHOOK_SECRET`, trigger **Comments**.

5. Comment `@claude what does this MR change?` on an MR.

## Limitations

- MRs from forks are not supported (the source branch doesn't exist in the target project).
- The `claude` job runs on the runner tagged `CLAUDE_RUNNER_TAG` (default `claude-runner`);
  the project's other jobs keep their own tags (e.g. shared runners). The Claude CLI is
  only installed (`CLAUDE_CODE_VERSION`) if that runner doesn't already have it.
