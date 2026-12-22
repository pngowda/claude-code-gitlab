# CLAUDE.md

GitLab-only Claude Code runner. Bun + TypeScript, single runtime dependency (`@gitbeaker/rest`).

## Commands

```bash
bun install
bun test test/              # all tests (includes a local-git push test and a fake Claude CLI)
bun run test:coverage
bun run typecheck           # root + webhook-server
```

## Layout

- `src/entrypoints/gitlab_entrypoint.ts` – CI entrypoint: prepare → runClaude → push → update comment
- `src/entrypoints/prepare.ts` – trigger + actor checks, tracking comment, prompt file
- `src/claude/` – spawns `claude -p --output-format stream-json`, parses output
- `src/gitlab/` – context/env parsing, prompt building, git commit/push + MR push options
- `src/providers/` – GitLab API wrapper
- `src/entrypoints/central_entrypoint.ts` + `src/central/` – option 2 (no server): reads
  `TRIGGER_PAYLOAD`, re-verifies via API, clones target, spawns gitlab_entrypoint in the clone
- `templates/claude-central.gitlab-ci.yml` – option 2 job (included by this repo's `.gitlab-ci.yml`)
- `templates/claude-webhook.gitlab-ci.yml` – option 1 job target projects include
- `webhook-server/` – option 1: separate package (Hono + Redis) that turns comments into pipelines

## Conventions

- Resource routing: `CLAUDE_RESOURCE_TYPE`/`CLAUDE_RESOURCE_ID` (webhook) win over `CI_MERGE_REQUEST_IID`.
- The GitLab token must never reach Claude's environment or `.git/config` before Claude exits.
- Run git via `spawnSync`/`execFileSync` with argv arrays, never shell strings.
- Option 2: never trust `TRIGGER_PAYLOAD` beyond IDs; re-fetch from the API.
- Never use `git config --global` (option 2 runs on a shared shell runner).
