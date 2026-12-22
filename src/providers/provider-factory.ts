/**
 * Provider Factory
 *
 * Builds a GitLabProvider from GitLab CI / webhook-trigger environment variables.
 */

import { GitLabProvider } from "./gitlab-provider";
import type { GitLabProviderOptions } from "./scm-provider";
import { resolveResourceIds } from "../gitlab/context";

export { resolveResourceIds };

const DEFAULT_GITLAB_HOST = "https://gitlab.com";

export interface ProviderFactoryOptions {
  token: string;
  triggerPhrase?: string;
  directPrompt?: string;
}

export function createProvider(
  options: ProviderFactoryOptions,
): GitLabProvider {
  const projectId = process.env.CI_PROJECT_ID;
  if (!projectId) {
    throw new Error("GitLab project ID is required (CI_PROJECT_ID)");
  }

  const gitlabOptions: GitLabProviderOptions = {
    token: options.token,
    projectId,
    ...resolveResourceIds(),
    host: process.env.CI_SERVER_URL || DEFAULT_GITLAB_HOST,
    pipelineUrl: process.env.CI_PIPELINE_URL,
    triggerPhrase: options.triggerPhrase,
    directPrompt: options.directPrompt,
  };

  return new GitLabProvider(gitlabOptions);
}

const TOKEN_ENV_VARS = ["CLAUDE_CODE_GL_ACCESS_TOKEN", "GITLAB_TOKEN"] as const;

/**
 * Returns the GitLab API token.
 *
 * Order: CLAUDE_CODE_GL_ACCESS_TOKEN, then GITLAB_TOKEN.
 * Values that look like an unexpanded CI variable (e.g. "$GITLAB_TOKEN")
 * are skipped: they mean the variable is not defined in CI/CD settings.
 */
export function getToken(env: NodeJS.ProcessEnv = process.env): string {
  for (const name of TOKEN_ENV_VARS) {
    const value = env[name];
    if (!value) continue;

    if (value.startsWith("$")) {
      console.error(
        `${name} looks unexpanded ("${value}"). Define it under Settings → CI/CD → Variables.`,
      );
      continue;
    }

    console.log(`Using ${name} for GitLab authentication`);
    return value;
  }

  throw new Error(
    `GitLab authentication required: set one of ${TOKEN_ENV_VARS.join(", ")}`,
  );
}

export { GitLabProvider };
