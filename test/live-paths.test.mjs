import assert from "node:assert/strict";
import test from "node:test";
import {
  cliVersionFileCandidates,
  logDirectoryCandidates,
  newestLogFolder,
} from "../scripts/live-paths.mjs";

test("macOS uses Application Support, not APPDATA", () => {
  const dirs = logDirectoryCandidates("darwin", {}, "/Users/me");
  assert.deepEqual(dirs, [
    "/Users/me/Library/Application Support/ai.opencode.desktop/logs",
  ]);
  const versions = cliVersionFileCandidates("darwin", {}, "/Users/me");
  assert.ok(
    versions.some((path) =>
      path.endsWith("/OpenCode.app/Contents/Resources/opencode-cli.version"),
    ),
  );
});

test("Windows keeps the APPDATA/LOCALAPPDATA paths", () => {
  const dirs = logDirectoryCandidates(
    "win32",
    { APPDATA: "C:/Users/me/AppData/Roaming" },
    "C:/Users/me",
  );
  assert.ok(dirs[0].endsWith("ai.opencode.desktop/logs"));
  assert.ok(dirs[0].includes("AppData/Roaming"));
  const versions = cliVersionFileCandidates(
    "win32",
    { LOCALAPPDATA: "C:/Users/me/AppData/Local" },
    "C:/Users/me",
  );
  assert.ok(versions[0].includes("Programs"));
});

test("Linux checks both config and data locations", () => {
  const dirs = logDirectoryCandidates("linux", {}, "/home/me");
  assert.equal(dirs.length, 2);
  assert.ok(cliVersionFileCandidates("linux", {}, "/home/me").length > 0);
});

test("the newest log folder is chosen by mtime, not name", () => {
  const chosen = newestLogFolder("logs", [
    { name: "20261215T081104", mtimeMs: 5000 },
    { name: "20261214T091159", mtimeMs: 1000 },
    { name: "20261216T000000", mtimeMs: 3000 },
  ]);
  assert.equal(chosen, "20261215T081104");
});

test("no log folders returns an empty name", () => {
  assert.equal(newestLogFolder("logs", []), "");
});
