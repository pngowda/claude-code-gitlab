/**
 * Works out how to start the Claude CLI: `CLAUDE_EXECUTABLE` if set
 * (a `.js` file runs through node), otherwise `claude` from `PATH`.
 */

export type Command = readonly [string, ...string[]];

export function resolveClaudeCommand(
  env: NodeJS.ProcessEnv = process.env,
): Command {
  const override = env.CLAUDE_EXECUTABLE?.trim();
  if (!override) return ["claude"];
  return override.endsWith(".js") ? ["node", override] : [override];
}
