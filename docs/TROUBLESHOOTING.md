# Troubleshooting

## Option 2: nothing happens after commenting `@claude`

1. **Webhook delivery** – target project → _Settings → Webhooks → Edit → Recent events_.
   `404`: wrong project ID or ref in the trigger URL; `400`/`403`: invalid trigger token;
   _"Requests to the local network are not allowed"_: see the admin setting in
   [OPTION2-CENTRAL.md](OPTION2-CENTRAL.md#5-webhook-in-each-target-project).
2. **Pipeline in `claude-code-gitlab`** – none at all: `workflow:` rules or the trigger token.
   Pipeline stuck _pending_: no runner with tag `CLAUDE_RUNNER_TAG` is available.
3. **Job log** says `Skipping: …` – the reason is printed (not in `CLAUDE_ALLOWED_PROJECTS`,
   author below Developer, bot comment, MR merged/closed, fork MR).
4. `claude CLI not found on this runner` – the job runs as the runner's user; make sure
   `claude` is on that user's `PATH` (shell executor) or in the image (Docker executor).
5. `git clone of … failed` – the bot token can't read the target project (Developer role
   missing) or the clone URL host is not reachable from the runner.

## Option 1: nothing happens after commenting `@claude`

1. **Webhook delivery** – in the target project open _Settings → Webhooks → Edit → Recent events_.
   - `401 unauthorized`: the webhook's _Secret token_ does not match `WEBHOOK_SECRET`.
   - `skipped`: the comment did not contain the trigger phrase.
   - `rate-limited` (429): the author exceeded `RATE_LIMIT_MAX` triggers in `RATE_LIMIT_WINDOW`.
   - `Failed to trigger pipeline` (500): see the webhook server log; usually the bot token
     lacks access to the project or the project has no `claude` job (template not included).
2. **Pipeline** – _Build → Pipelines_ should show a pipeline with a `claude` job.
   If other jobs run too, add `when: never` rules for `$CLAUDE_TRIGGER == "true"` to them.

## `GitLab authentication required` / variable looks unexpanded

The job log shows:

```
CLAUDE_CODE_GL_ACCESS_TOKEN looks unexpanded ("$CLAUDE_CODE_GL_ACCESS_TOKEN").
```

The variable is not defined for this job. Add it under _Settings → CI/CD → Variables_
(project or group). Claude pipelines run on feature branches, so the variable must
**not** be _Protected_ unless those branches are protected too.

Token requirements:

- Scopes: `api`, `write_repository` (plus `read_repository` for project access tokens).
- The token's user/bot needs at least **Developer** role to push and comment.

## `User '…' needs at least Developer access to trigger Claude`

Only members with Developer (30) or higher may trigger runs that can push code.
Raise the user's role or, for testing only, set `CC_SKIP_PRE_CHECK=1` on the job.

## `User '…' is not an active human user`

Comments from bot / project-bot accounts are ignored to avoid loops.

## Claude answered but did not change files

Claude can only edit files if `ALLOWED_TOOLS` contains `Edit`/`Write` (the template
default does). With read-only tools Claude replies in the tracking comment only.

## Push fails

- `remote: You are not allowed to push code to protected branches`: the MR source branch
  is protected; the bot needs permission to push there.
- `git clone` of this repository fails in `before_script`: add the target project to
  this repository's _Settings → CI/CD → Job token permissions_ allowlist, or make this
  repository internal.

## Corporate proxy / custom CA

Set `NODE_EXTRA_CA_CERTS` (file-type CI variable) so both `@gitbeaker/rest` and the
Claude CLI trust your CA. Point `CLAUDE_IMAGE` at an internal registry mirror if
Docker Hub is not reachable, and configure `npm_config_registry` / `BUN_CONFIG_REGISTRY`
for an internal npm mirror.
