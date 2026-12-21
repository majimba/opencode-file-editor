// Workspace root compatibility across OpenCode Desktop versions.
//
// The 2.2/2.5 host exposes `file.root`; Desktop 2.4.1 reports that older
// plugins saw no root because the field moved to `file.absolute`. Accept either
// string and fall back to the session directory, so the tree and open-file
// canonicalisation keep working whichever shape the host sends.
export type FileHostShape = {
  readonly root?: unknown;
  readonly absolute?: unknown;
};

function usable(value: unknown): string {
  return typeof value === "string" && value.length > 0 ? value : "";
}

export function workspaceRoot(file: FileHostShape, fallback = ""): string {
  return usable(file.root) || usable(file.absolute) || usable(fallback);
}
