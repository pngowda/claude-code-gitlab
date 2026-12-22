import { homedir } from "os";
import { join } from "path";
import { mkdir, readFile, writeFile } from "fs/promises";

type Settings = Record<string, unknown>;

async function readExistingSettings(settingsPath: string): Promise<Settings> {
  try {
    const content = await readFile(settingsPath, "utf-8");
    return content.trim() ? (JSON.parse(content) as Settings) : {};
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new Error(`Failed to read ${settingsPath}: ${error}`);
  }
}

/** Settings input may be a JSON string or a path to a JSON file. */
async function parseSettingsInput(settingsInput: string): Promise<Settings> {
  try {
    return JSON.parse(settingsInput) as Settings;
  } catch {
    try {
      const fileContent = await readFile(settingsInput, "utf-8");
      return JSON.parse(fileContent) as Settings;
    } catch (fileError) {
      throw new Error(`Failed to process settings input: ${fileError}`);
    }
  }
}

/**
 * Writes ~/.claude/settings.json, merging optional user-supplied settings.
 * Project MCP servers (.mcp.json in the repo) are always enabled.
 */
export async function setupClaudeCodeSettings(
  settingsInput?: string,
  homeDir?: string,
): Promise<void> {
  const claudeDir = join(homeDir ?? homedir(), ".claude");
  const settingsPath = join(claudeDir, "settings.json");
  console.log(`Setting up Claude settings at: ${settingsPath}`);

  await mkdir(claudeDir, { recursive: true });

  const existing = await readExistingSettings(settingsPath);
  const input = settingsInput?.trim()
    ? await parseSettingsInput(settingsInput)
    : {};

  const settings: Settings = {
    ...existing,
    ...input,
    enableAllProjectMcpServers: true,
  };

  await writeFile(settingsPath, JSON.stringify(settings, null, 2));
  console.log("Settings saved successfully");
}
