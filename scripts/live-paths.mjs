// Where OpenCode Desktop keeps its logs and bundled CLI version on each OS.
// Kept in one small module so verify-live can be tested without a running app,
// and so macOS support is not a string that only exists on the author's laptop.
import { join } from "node:path";

export function logDirectoryCandidates(platform, env, home) {
  if (platform === "win32") {
    return [join(env.APPDATA ?? "", "ai.opencode.desktop", "logs")];
  }
  if (platform === "darwin") {
    return [
      join(home, "Library", "Application Support", "ai.opencode.desktop", "logs"),
    ];
  }
  const config = env.XDG_CONFIG_HOME || join(home, ".config");
  const data = env.XDG_DATA_HOME || join(home, ".local", "share");
  return [
    join(config, "ai.opencode.desktop", "logs"),
    join(data, "ai.opencode.desktop", "logs"),
  ];
}

export function cliVersionFileCandidates(platform, env, home) {
  const override = env.OPENCODE_CLI_VERSION_FILE;
  const list = [];
  if (override) list.push(override);
  if (platform === "win32") {
    list.push(
      join(
        env.LOCALAPPDATA ?? "",
        "Programs",
        "ai.opencode.desktop",
        "resources",
        "opencode-cli.version",
      ),
    );
  } else if (platform === "darwin") {
    list.push(
      "/Applications/OpenCode.app/Contents/Resources/opencode-cli.version",
      join(
        home,
        "Applications",
        "OpenCode.app",
        "Contents",
        "Resources",
        "opencode-cli.version",
      ),
    );
  } else {
    list.push(
      "/opt/OpenCode/resources/opencode-cli.version",
      "/usr/lib/opencode/resources/opencode-cli.version",
    );
  }
  return list;
}

export function newestLogFolder(logsDir, entries) {
  // A folder's mtime changes whenever main.log is appended, so it beats name
  // sorting when a session started yesterday and is still running today.
  const dirs = entries
    .map((entry) => ({
      name: entry.name,
      mtimeMs: entry.mtimeMs ?? 0,
    }))
    .sort((a, b) => b.mtimeMs - a.mtimeMs || a.name.localeCompare(b.name));
  return dirs[0]?.name ?? "";
}
