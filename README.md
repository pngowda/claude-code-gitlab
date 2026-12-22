# claude-code-gitlab

Run Claude Code (the `claude` CLI) from GitLab CI when someone
mentions `@claude` in an issue or merge request comment. Claude reads the issue/MR (including the
diff and discussion), works in a checkout of the repository, and then:

- **answers** in a tracking comment, and
- if it changed files, **commits and pushes** them — to the MR's source branch, or to a new
  branch with a merge request opened automatically when triggered from an issue.

## Two ways to run it

Both share the same core (`src/entrypoints/gitlab_entrypoint.ts`). They can run side by
side, for different projects.

|                            | **Option 2 – central project**                     | **Option 1 – webhook server**                                    |
| -------------------------- | -------------------------------------------------- | ---------------------------------------------------------------- |
| Guide                      | [docs/OPTION2-CENTRAL.md](docs/OPTION2-CENTRAL.md) | [docs/OPTION1-WEBHOOK-SERVER.md](docs/OPTION1-WEBHOOK-SERVER.md) |
| Extra infrastructure       | none – a runner with the `claude` CLI              | always-on host for `webhook-server/` (Docker)                    |
| Where the pipeline runs    | in `claude-code-gitlab` (your Claude runner)       | in the commented project (its runners)                           |
| Changes per target project | one webhook + allow-list entry                     | webhook, CI `include:`, CI variables, job-token access           |
| Secrets live in            | `claude-code-gitlab` only                          | every target project                                             |
| Rate limiting              | no (runner concurrency)                            | yes (Redis, per user)                                            |
| CI template                | `templates/claude-central.gitlab-ci.yml`           | `templates/claude-webhook.gitlab-ci.yml`                         |

In both cases the core then:

1. **prepare** – checks the trigger and that the author is an active human with ≥ Developer
   access (and not the bot), posts "🤖 Claude is working on this...", fetches the MR/issue,
   diff and discussions, writes the prompt;
2. **run** – `claude -p --output-format stream-json` with GitLab tokens removed from its env;
3. **push** – if files changed: commit, configure push auth, `git push`
   (MR → its source branch; issue → new branch + MR via push options);
4. **report** – updates the tracking comment with the answer, MR link, cost and duration.

Don't configure both options' webhooks in the same project – every comment would be
answered twice.

## Configuration

Set these in the CI template or as CI/CD variables (option 2: in `claude-code-gitlab`;
option 1: in the target project). Defaults come from the templates.

| Variable                                         | Default                                      | Purpose                                                                                                       |
| ------------------------------------------------ | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `CLAUDE_ALLOWED_PROJECTS`                        | – (required, option 2)                       | Project paths Claude may serve; `*` = any                                                                     |
| `CLAUDE_RUNNER_TAG`                              | `claude-runner`                              | Option 2: tag of your runner with the `claude` CLI (placeholder)                                              |
| `CLAUDE_EXECUTABLE`                              | `claude` from `PATH`                         | Full path of the Claude CLI if it isn't on `PATH`                                                             |
| `CLAUDE_RUNNER_PRECONFIGURED`                    | –                                            | `1`: runner's `claude` is already authenticated; skip API-key check and leave `~/.claude/settings.json` alone |
| `CLAUDE_GITLAB_PROJECT`                          | – (required, option 1)                       | Path of your copy of this repository                                                                          |
| `CLAUDE_GITLAB_REF`                              | `main`                                       | Option 1: branch/tag of this repository to run                                                                |
| `CLAUDE_CODE_VERSION`                            | `latest`                                     | Option 1: `@anthropic-ai/claude-code` version to install                                                      |
| `CLAUDE_IMAGE`                                   | `oven/bun:1`                                 | Option 1: job image (needs bun; git is installed if missing)                                                  |
| `CLAUDE_MODEL`                                   | option 1: `sonnet`; option 2: runner default | Model passed to `claude --model`                                                                              |
| `ANTHROPIC_BASE_URL` + `ANTHROPIC_AUTH_TOKEN`    | –                                            | Anthropic-compatible gateway (e.g. LiteLLM); token sent as Bearer                                             |
| `ANTHROPIC_DEFAULT_HAIKU_MODEL`                  | –                                            | Gateway name of the small model Claude Code uses for background tasks                                         |
| `ALLOWED_TOOLS`                                  | read + edit tools, read-only git             | `--allowedTools`; drop `Edit`/`Write` for answer-only mode                                                    |
| `DISALLOWED_TOOLS`                               | –                                            | `--disallowedTools`                                                                                           |
| `MAX_TURNS`                                      | –                                            | `--max-turns`                                                                                                 |
| `TIMEOUT_MINUTES`                                | `30`                                         | Hard timeout for the Claude run                                                                               |
| `FALLBACK_MODEL`                                 | –                                            | `--fallback-model`                                                                                            |
| `SYSTEM_PROMPT` / `APPEND_SYSTEM_PROMPT`         | –                                            | Replace / extend Claude's system prompt                                                                       |
| `MCP_CONFIG`                                     | –                                            | `--mcp-config` JSON or path                                                                                   |
| `CLAUDE_SETTINGS`                                | –                                            | JSON or path merged into `~/.claude/settings.json`                                                            |
| `CLAUDE_ENV`                                     | –                                            | Extra env for Claude, one `KEY: value` per line                                                               |
| `TRIGGER_PHRASE`                                 | `@claude`                                    | Mention that triggers Claude (option 1: must match the webhook server's)                                      |
| `CLAUDE_GIT_USER_NAME` / `CLAUDE_GIT_USER_EMAIL` | `Claude[bot]` / `claude-bot@noreply.invalid` | Commit identity                                                                                               |
| `CC_SKIP_PRE_CHECK`                              | –                                            | `1` skips the Developer-role check (testing only)                                                             |

Set by the webhook server (option 1) or the central entrypoint (option 2) – you normally
don't set these:
`CLAUDE_TRIGGER`, `CLAUDE_RESOURCE_TYPE` (`merge_request`/`issue`), `CLAUDE_RESOURCE_ID`,
`CLAUDE_AUTHOR`, `CLAUDE_BRANCH`, `CLAUDE_NOTE`, `DIRECT_PROMPT`, `GITLAB_WEBHOOK_PAYLOAD`.

## Security model

- **Option 2 trigger** – the webhook payload is treated as a pointer only: project, comment,
  author and MR/issue are re-read from the API; only `CLAUDE_ALLOWED_PROJECTS` are served.
  Set _Minimum role to use pipeline variables_ to _No one allowed_ in `claude-code-gitlab` so the
  trigger URL cannot override variables. The target clone gets credentials via environment,
  and is deleted after the run.
- **Option 1 webhook** – requests must carry the shared secret (constant-time compare); the
  server refuses to start without `WEBHOOK_SECRET`. Per-user rate limiting via Redis.
- **Who can trigger** – the commenter must have at least Developer access to the project,
  checked against the GitLab API in the job; the bot's own comments are ignored.
- **Secrets vs. Claude** – `CLAUDE_CODE_GL_ACCESS_TOKEN`, `GITLAB_TOKEN` and `CI_JOB_TOKEN` are
  removed from Claude's environment, and push credentials are written to the git remote only
  after Claude has exited.
- **Prompt injection** – issue/MR text is untrusted input. Claude acts with the tools you allow in
  `ALLOWED_TOOLS`; keep `Bash` restricted and remember that pushes go through normal MR review.
- Project MCP servers (`.mcp.json` in the target repo) are enabled; only onboard repositories
  whose contents you trust.

## Development

Requires Bun ≥ 1.1.

```bash
bun install
bun test test/            # unit + local-git integration tests
bun run test:coverage
bun run typecheck         # root + webhook-server (run `bun install` in webhook-server first)
bun run format
```

```
src/
  entrypoints/gitlab_entrypoint.ts   core: prepare → run → push → report
  entrypoints/prepare.ts             trigger/actor checks, tracking comment, prompt file
  entrypoints/central_entrypoint.ts  option 2: verify trigger payload, clone target, run core
  central/                           option 2: payload parsing, API verification, clone
  claude/                            Claude CLI runner, output parsing, settings, env checks
  gitlab/                            context, webhook payload, data fetcher, prompt,
                                     git push / MR creation, tracking comment format
  providers/                         GitLab API wrapper (@gitbeaker/rest)
templates/claude-central.gitlab-ci.yml   option 2 job (included by .gitlab-ci.yml here)
templates/claude-webhook.gitlab-ci.yml   option 1 job (included by target projects)
webhook-server/                      option 1: Hono + Redis service turning comments into pipelines
docs/                                setup guides per option, troubleshooting
```

## License

MIT – see [LICENSE](LICENSE). Derived from Anthropic's
[`claude-code-action`](https://github.com/anthropics/claude-code-action).
