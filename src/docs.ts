// Docs navigator helpers for the window half of the plugin: doc detection,
// titles, ordering, search, neighbor stepping, docs index and agent-brief
// rendering. Pure string logic; workspace doc paths are POSIX-relative.

import { outlineMarkdown, slugifyHeading } from "./markdown";
import type { Heading } from "./markdown";

export type DocEntry = {
  path: string;
  title: string;
  headings?: readonly Heading[];
};

const MAX_HEADINGS_PER_DOC = 20;
const AGENT_BRIEF_TEXT_LIMIT = 12000;

function normalizeSlashes(path: string): string {
  return (path ?? "").replace(/\\/g, "/");
}

function cleanText(value: string): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function escapeLinkText(value: string): string {
  return value.replace(/\[/g, "\\[").replace(/\]/g, "\\]");
}

function pathSegments(path: string): string[] {
  return normalizeSlashes(path)
    .split("/")
    .filter((part) => part !== "" && part !== ".");
}

/** Markdown-family file extension, case-insensitive. */
export function isDocPath(path: string): boolean {
  return /\.(md|markdown|mdown|mdx)$/i.test(path ?? "");
}

/** First H1 in the text (outside frontmatter/fences), else the fallback. */
export function docTitle(text: string, fallback: string): string {
  for (const heading of outlineMarkdown(text ?? "")) {
    if (heading.level === 1 && heading.text.trim() !== "")
      return heading.text.trim();
  }
  return fallback ?? "";
}

/**
 * Human title from a path alone: basename without extension, except that
 * index/readme files take their parent folder name when there is one; a root
 * README is "README" and a root index is "Index".
 */
export function inferDocTitle(path: string): string {
  const normalized = normalizeSlashes(path ?? "").replace(/\/+$/, "");
  if (!normalized) return "Untitled";
  const parts = normalized
    .split("/")
    .filter((part) => part !== "" && part !== ".");
  const base = parts[parts.length - 1];
  if (!base) return "Untitled";
  const dot = base.lastIndexOf(".");
  const stem = dot > 0 ? base.slice(0, dot) : base;
  if (!stem) return "Untitled";
  const lower = stem.toLowerCase();
  if (lower === "index" || lower === "readme") {
    const parent = parts.length > 1 ? (parts[parts.length - 2] ?? "") : "";
    if (parent && parent !== "..") return parent;
    return lower === "readme" ? "README" : "Index";
  }
  return stem;
}

function isReadmePath(path: string): boolean {
  const parts = pathSegments(path);
  const base = parts[parts.length - 1];
  if (!base) return false;
  const dot = base.lastIndexOf(".");
  const stem = (dot > 0 ? base.slice(0, dot) : base).toLowerCase();
  return stem === "readme";
}

function comparePaths(a: string, b: string): number {
  const left = normalizeSlashes(a ?? "");
  const right = normalizeSlashes(b ?? "");
  const leftDepth = pathSegments(left).length;
  const rightDepth = pathSegments(right).length;
  if (leftDepth !== rightDepth) return leftDepth - rightDepth;
  const leftReadme = isReadmePath(left);
  const rightReadme = isReadmePath(right);
  if (leftReadme !== rightReadme) return leftReadme ? -1 : 1;
  const locale = left.localeCompare(right, "en", {
    numeric: true,
    sensitivity: "variant",
  });
  if (locale !== 0) return locale;
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

/**
 * Shallow docs first; among equal depth a README leads, then locale order
 * (numeric-aware, fixed to "en" so the order is deterministic across machines).
 * Separators are normalized for comparison; the original strings are returned.
 */
export function sortDocPaths(paths: readonly string[]): string[] {
  return [...(paths ?? [])].sort(comparePaths);
}

/** Case-insensitive search: every query token must appear in path or title. */
export function filterDocs<T extends { path: string; title?: string }>(
  docs: readonly T[],
  query: string,
): T[] {
  const list = docs ?? [];
  const tokens = (query ?? "")
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token !== "");
  if (tokens.length === 0) return [...list];
  return list.filter((doc) => {
    const haystack = `${(doc.path ?? "").toLowerCase()}\n${(doc.title ?? "").toLowerCase()}`;
    return tokens.every((token) => haystack.includes(token));
  });
}

/** Previous/next doc in sorted order; no wrap at either end. */
export function docNeighbors(
  paths: readonly string[],
  activePath: string,
): { previous?: string; next?: string } {
  const sorted = sortDocPaths(paths ?? []);
  if (!activePath) return {};
  let index = sorted.indexOf(activePath);
  if (index === -1) {
    const target = normalizeSlashes(activePath);
    index = sorted.findIndex((entry) => normalizeSlashes(entry) === target);
  }
  if (index === -1) return {};
  const result: { previous?: string; next?: string } = {};
  const previous = sorted[index - 1];
  if (previous !== undefined) result.previous = previous;
  const next = sorted[index + 1];
  if (next !== undefined) result.next = next;
  return result;
}

function linkSegments(path: string): string[] {
  return path.split("/").filter((part) => part !== "" && part !== ".");
}

/**
 * POSIX relative link from a directory to a path. Both are workspace-relative
 * in normal use (or both absolute); mixed absolute/relative calls fall back to
 * the target unchanged because the workspace root is unknown here.
 */
export function relativeDocLink(fromDirectory: string, toPath: string): string {
  const from = normalizeSlashes(fromDirectory ?? "");
  const to = normalizeSlashes(toPath ?? "");
  const fromAbsolute = from.startsWith("/");
  const toAbsolute = to.startsWith("/");
  if (fromAbsolute !== toAbsolute) return to;
  const fromParts = linkSegments(from);
  const toParts = linkSegments(to);
  let common = 0;
  const limit = Math.min(fromParts.length, toParts.length);
  while (common < limit && fromParts[common] === toParts[common]) common += 1;
  const merged: string[] = [];
  for (let index = common; index < fromParts.length; index += 1)
    merged.push("..");
  for (let index = common; index < toParts.length; index += 1)
    merged.push(toParts[index] ?? "");
  return merged.length === 0 ? "." : merged.join("/");
}

/**
 * Markdown docs index for `.opencode/docs-index.md`: deterministic list of doc
 * links plus nested heading bullets (levels 1–3, H1 matching the title omitted,
 * at most 20 heading bullets per doc).
 */
export function buildDocsIndex(
  entries: readonly DocEntry[],
  options?: { indexDirectory?: string; title?: string },
): string {
  const title = cleanText(options?.title ?? "") || "Docs index";
  const indexDirectory = options?.indexDirectory ?? ".opencode";
  const docs = (entries ?? [])
    .map((entry) => ({ entry, path: normalizeSlashes(entry?.path ?? "") }))
    .filter((item) => item.path.trim() !== "");
  const order = sortDocPaths(docs.map((item) => item.path));
  const rank = new Map<string, number>();
  for (let index = 0; index < order.length; index += 1) {
    const path = order[index] ?? "";
    if (!rank.has(path)) rank.set(path, index);
  }
  const sorted = [...docs].sort(
    (a, b) => (rank.get(a.path) ?? 0) - (rank.get(b.path) ?? 0),
  );

  const lines: string[] = [
    `# ${title}`,
    "",
    "Generated by opencode-file-editor-plus. Re-run after docs change.",
    "",
    `${sorted.length} ${sorted.length === 1 ? "doc" : "docs"}`,
    "",
  ];

  if (sorted.length === 0) {
    lines.push(
      "No Markdown documents found. Add Markdown files to this workspace (for example `README.md` or `docs/guide.md`), then re-run the docs index.",
    );
    return `${lines.join("\n")}\n`;
  }

  for (const { entry, path } of sorted) {
    const docName = cleanText(entry?.title ?? "") || inferDocTitle(path);
    const link = relativeDocLink(indexDirectory, path);
    lines.push(`- [${escapeLinkText(docName)}](${link})`);
    let shown = 0;
    for (const heading of entry?.headings ?? []) {
      if (!heading) continue;
      if (heading.level < 1 || heading.level > 3) continue;
      const headingText = cleanText(heading.text ?? "");
      if (!headingText) continue;
      if (heading.level === 1 && headingText === docName) continue;
      if (shown >= MAX_HEADINGS_PER_DOC) break;
      shown += 1;
      const slug =
        (heading.slug ?? "") || slugifyHeading(headingText) || "section";
      lines.push(
        `  - [${escapeLinkText(headingText)}](${link}#${slug})`,
      );
    }
  }
  return `${lines.join("\n")}\n`;
}

function normalizeRoot(root: string): string {
  const slashes = normalizeSlashes(root ?? "");
  if (slashes === "") return "";
  const trimmed = slashes.replace(/\/+$/, "");
  return trimmed === "" ? "/" : trimmed;
}

function joinRootPath(root: string, relative: string): string {
  const base = normalizeRoot(root);
  const rel = normalizeSlashes(relative ?? "").replace(/^\/+/, "");
  if (!base) return rel;
  if (!rel) return base;
  if (base === "/") return `/${rel}`;
  return `${base}/${rel}`;
}

function fenceFor(text: string): string {
  let longest = 0;
  for (const run of text.match(/`+/g) ?? [])
    longest = Math.max(longest, run.length);
  return "`".repeat(Math.max(3, longest + 1));
}

function fencedBlock(text: string): string {
  const fence = fenceFor(text);
  const body = text === "" || text.endsWith("\n") ? text : `${text}\n`;
  return `${fence}md\n${body}${fence}`;
}

/**
 * Paste-ready Markdown brief for an AI agent chat: workspace root, generation
 * time, document map with headings, and optionally the active document's full
 * text (capped at 12000 characters with a truncation note).
 */
export function renderAgentBrief(input: {
  root: string;
  docs: readonly DocEntry[];
  active?: { path: string; text: string };
  generatedAt?: string;
}): string {
  const root = normalizeRoot(input?.root ?? "");
  const generatedAt =
    input?.generatedAt && input.generatedAt !== ""
      ? input.generatedAt
      : new Date().toISOString();
  const docs = (input?.docs ?? [])
    .map((doc) => ({ doc, path: normalizeSlashes(doc?.path ?? "") }))
    .filter((item) => item.path.trim() !== "");
  const order = sortDocPaths(docs.map((item) => item.path));
  const rank = new Map<string, number>();
  for (let index = 0; index < order.length; index += 1) {
    const path = order[index] ?? "";
    if (!rank.has(path)) rank.set(path, index);
  }
  const sorted = [...docs].sort(
    (a, b) => (rank.get(a.path) ?? 0) - (rank.get(b.path) ?? 0),
  );

  const lines: string[] = [
    "# Agent brief",
    "",
    `- Workspace root: ${root ? `\`${root}\`` : "_not set_"}`,
    `- Generated: ${generatedAt}`,
    `- Docs: ${sorted.length}`,
    "",
    "Please read the files from disk before making changes; this brief is a map, not a substitute for the source files. The machine-readable docs map is `.opencode/docs-index.md`.",
    "",
    "## Documents",
    "",
  ];

  if (sorted.length === 0) {
    lines.push("No documents were provided.");
  } else {
    sorted.forEach(({ doc, path }, index) => {
      const title = cleanText(doc?.title ?? "") || inferDocTitle(path);
      lines.push(`${index + 1}. \`${path}\` — ${title}`);
      const headings = (doc?.headings ?? [])
        .map((heading) => cleanText(heading?.text ?? ""))
        .filter((heading) => heading !== "");
      if (headings.length > 0)
        lines.push(`   - Headings: ${headings.join(", ")}`);
    });
  }

  const active = input?.active;
  if (active) {
    const source = active.text ?? "";
    const path = normalizeSlashes(active.path ?? "");
    const absolute = joinRootPath(root, path);
    const title = docTitle(source, path ? inferDocTitle(path) : "Untitled");
    const truncated = source.length > AGENT_BRIEF_TEXT_LIMIT;
    const shown = truncated
      ? source.slice(0, AGENT_BRIEF_TEXT_LIMIT)
      : source;
    lines.push("");
    lines.push("## Active document");
    lines.push("");
    lines.push(`- Absolute path: \`${absolute}\``);
    lines.push(`- Title: ${title}`);
    lines.push("");
    lines.push(fencedBlock(shown));
    if (truncated) {
      lines.push("");
      lines.push(
        `_Truncated: showing the first ${AGENT_BRIEF_TEXT_LIMIT} of ${source.length} characters. Read the full file from disk for the rest._`,
      );
    }
  }

  return `${lines.join("\n")}\n`;
}
