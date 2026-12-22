# Option 2 – Central project (no server)

The `claude-code-gitlab` project itself runs Claude. Target projects only get a webhook; no CI
changes, no secrets and no runner setup in them.

> GitLab documents webhook-to-trigger delivery for push and tag events, not comment events.
> Verify it on your instance first: [VERIFY-TRIGGER.md](VERIFY-TRIGGER.md).

```
comment "@claude …" on MR !4 in my-group/app
  │  app's Comments webhook
  ▼
POST <GITLAB>/api/v4/projects/<CLAUDE_GITLAB_ID>/ref/main/trigger/pipeline?token=…
  │  GitLab stores the webhook body in the file variable TRIGGER_PAYLOAD
  ▼
pipeline in my-group/claude-code-gitlab → job `claude-central` on your Claude runner
  1. not an MR/issue comment, or no @claude          → exit in seconds
  2. re-read project, comment, author via API        (payload can be forged)
  3. project in CLAUDE_ALLOWED_PROJECTS? author ≥ Developer? not the bot?
  4. MR → its source branch; issue → create claude/issue-<iid>-<title>-<ts>
  5. clone my-group/app at that branch into a temp dir (token via env, not on disk)
  6. run the shared entrypoint there: tracking comment → Claude → push → update comment
  7. delete the clone
```

## Setup

### 1. Host this repository

Push it to your GitLab, e.g. `my-group/claude-code-gitlab`. Note its **project ID**
(project overview page). Keep `main` protected (the default).

### 2. Runner

Assign your runner to this project with a tag of your choice and set `CLAUDE_RUNNER_TAG` in `.gitlab-ci.yml`
to it (`claude-runner` is only a placeholder). The runner needs, for the user it runs jobs as:

- `git`
- the `claude` CLI, working non-interactively: `claude -p "say hi"` should answer
- `bun`, or `node`/`npx` (the job then uses `npx -y bun`)

Only `claude-central` uses this runner. The repository's own `test` / `typecheck` jobs run
on the shared runners (`SHARED_RUNNER_TAG`, placeholder `linux-docker`, image
`oven/bun:1` – point it at your registry mirror if Docker Hub is blocked).

Docker executor instead of shell? Uncomment `image:` in `templates/claude-central.gitlab-ci.yml`
and use an image that contains the tools above.

### 3. Bot token

A token for a bot user or a **group** access token (a project access token can only see its
own project), scopes `api` + `write_repository`, with **Developer** role in every target
project.

### 4. CI/CD settings of `my-group/claude-code-gitlab`

_Settings → CI/CD → Variables_:

| Variable                                                                                              | Value                                                            | Flags             |
| ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ----------------- |
| `CLAUDE_CODE_GL_ACCESS_TOKEN`                                                                         | bot token                                                        | Masked, Protected |
| `CLAUDE_ALLOWED_PROJECTS`                                                                             | `my-group/app, my-group/lib` (`*` = any project the bot can see) |                   |
| `CLAUDE_RUNNER_PRECONFIGURED`                                                                         | `1` if the runner's `claude` is already authenticated            |                   |
| `ANTHROPIC_API_KEY` _or_ `ANTHROPIC_AUTH_TOKEN` + `ANTHROPIC_BASE_URL` _or_ `CLAUDE_CODE_OAUTH_TOKEN` | only if not preconfigured                                        | Masked, Protected |

Same page → **Minimum role to use pipeline variables → "No one allowed"**.
⚠️ Required: otherwise anyone who can see the trigger URL (maintainers of target projects
can) could append `variables[...]` to it and override `CLAUDE_ALLOWED_PROJECTS` or
`ALLOWED_TOOLS`.

_Settings → CI/CD → Pipeline trigger tokens_ → **Add new token**.

### 5. Webhook in each target project

_Settings → Webhooks → Add new webhook_:

- URL: `https://<your-gitlab>/api/v4/projects/<CLAUDE_GITLAB_ID>/ref/main/trigger/pipeline?token=<TRIGGER_TOKEN>`
- Trigger: **Comments** only
- Secret token: leave empty (the trigger token in the URL authenticates)

Add the project path to `CLAUDE_ALLOWED_PROJECTS`.

Self-hosted GitLab: the webhook calls GitLab itself. If the test delivery fails with
_"Requests to the local network are not allowed"_, an admin must allow it:
_Admin → Settings → Network → Outbound requests_ (allow-list your GitLab host).

### 6. Try it

Comment `@claude what does this MR change?` on an MR in a target project. A pipeline appears
in `my-group/claude-code-gitlab`, then a "🤖 Claude is working on this..." comment on the MR that
is updated with the answer.

## Things to know

- **Every comment in a target project starts a (short) pipeline** in the central project.
  Comments without `@claude` exit within seconds, but they appear in the pipeline list.
- **The "View job details" link points to the central project.** People without access to
  `my-group/claude-code-gitlab` get a 404 there; add them as Reporter if they should see logs.
- **Skipped runs are silent.** Not allow-listed, author below Developer, closed MR, fork MR:
  the job log of the central pipeline says why ("Skipping: …").
- **No rate limiting** (unlike option 1). Concurrency is bounded by your runner's `concurrent`
  setting.
- Configuration (`ALLOWED_TOOLS`, `CLAUDE_MODEL`, `MAX_TURNS`, …) lives in
  `templates/claude-central.gitlab-ci.yml` or as CI/CD variables of this project and
  applies to all target projects. See the configuration table in the README.

## Running both options in parallel

Use option 2 for some projects and option 1 for others. Do **not** configure both webhooks
in the same project: each comment would then be answered twice.
