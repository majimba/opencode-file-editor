// Review comments anchored to a file, a line, or a selected range. Pure data
// and formatting so the window can use it and tests can run it without a host;
// persistence lives in ./review-store.

export type ReviewComment = {
  id: string;
  path: string; // absolute file path if given, else normalized as supplied
  line: number; // 1-based start line
  endLine?: number; // 1-based end line when selection spans lines or is provided
  quote: string; // selected text, trimmed, capped
  note: string; // reviewer note, trimmed
  createdAt: string; // ISO timestamp
  resolved: boolean;
};

export type ReviewCounts = { open: number; resolved: number; total: number };

const QUOTE_LIMIT = 1000;
const SELECTION_QUOTE_LIMIT = 500;
const DEFAULT_CREATED_AT = "1970-01-01T00:00:00.000Z";

let idSequence = 0;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function capText(text: string, limit: number): string {
  if (text.length <= limit) return text;
  return `${text.slice(0, Math.max(0, limit - 1))}…`;
}

function nextReviewId(): string {
  idSequence += 1;
  const random = Math.random().toString(36).slice(2, 8);
  return `r-${Date.now().toString(36)}-${random}${idSequence.toString(36)}`;
}

function validLine(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const line = Math.floor(value);
  return line >= 1 ? line : null;
}

function validEndLine(value: unknown, line: number): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const endLine = Math.floor(value);
  return endLine >= line ? endLine : undefined;
}

function cleanNote(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const note = value.trim();
  return note.length > 0 ? note : null;
}

function cleanQuote(value: unknown): string {
  if (typeof value !== "string") return "";
  return capText(value.trim(), QUOTE_LIMIT);
}

function cleanTimestamp(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

/** Builds the object with a fixed key order and no `endLine: undefined` key. */
function makeComment(fields: {
  id: string;
  path: string;
  line: number;
  endLine: number | undefined;
  quote: string;
  note: string;
  createdAt: string;
  resolved: boolean;
}): ReviewComment {
  const base: ReviewComment = {
    id: fields.id,
    path: fields.path,
    line: fields.line,
    quote: fields.quote,
    note: fields.note,
    createdAt: fields.createdAt,
    resolved: fields.resolved,
  };
  if (fields.endLine === undefined) return base;
  return {
    id: fields.id,
    path: fields.path,
    line: fields.line,
    endLine: fields.endLine,
    quote: fields.quote,
    note: fields.note,
    createdAt: fields.createdAt,
    resolved: fields.resolved,
  };
}

function parseComment(value: unknown): ReviewComment | null {
  if (!isRecord(value)) return null;
  const id = typeof value["id"] === "string" ? value["id"].trim() : "";
  const path = typeof value["path"] === "string" ? value["path"].trim() : "";
  const line = validLine(value["line"]);
  const note = cleanNote(value["note"]);
  if (id.length === 0 || path.length === 0 || line === null || note === null) {
    return null;
  }
  return makeComment({
    id,
    path,
    line,
    endLine: validEndLine(value["endLine"], line),
    quote: cleanQuote(value["quote"]),
    note,
    createdAt: cleanTimestamp(value["createdAt"], DEFAULT_CREATED_AT),
    resolved: value["resolved"] === true,
  });
}

function canonicalComment(comment: ReviewComment): ReviewComment {
  const line = validLine(comment.line) ?? 1;
  return makeComment({
    id: comment.id.trim(),
    path: comment.path.trim(),
    line,
    endLine: validEndLine(comment.endLine, line),
    quote: cleanQuote(comment.quote),
    note: comment.note.trim(),
    createdAt: cleanTimestamp(comment.createdAt, DEFAULT_CREATED_AT),
    resolved: comment.resolved === true,
  });
}

function toEntries(value: unknown): unknown[] {
  if (Array.isArray(value)) return value as unknown[];
  if (isRecord(value)) {
    const nested: unknown = value["comments"];
    if (Array.isArray(nested)) return nested as unknown[];
  }
  return [];
}

export function parseReviewState(
  raw: string | null | undefined,
): ReviewComment[] {
  if (typeof raw !== "string" || raw.trim().length === 0) return [];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  const comments: ReviewComment[] = [];
  for (const entry of toEntries(value)) {
    const comment = parseComment(entry);
    if (comment !== null) comments.push(comment);
  }
  return comments;
}

export function serializeReviewState(
  comments: readonly ReviewComment[],
): string {
  const normalized = comments.map(canonicalComment);
  return JSON.stringify({ version: 1, comments: normalized });
}

export function createReviewComment(input: {
  path: string;
  line: number;
  endLine?: number;
  quote?: string;
  note: string;
  id?: string;
  now?: string;
  resolved?: boolean;
}): ReviewComment {
  const note = cleanNote(input.note);
  if (note === null) throw new Error("A review comment needs a note.");
  const line = validLine(input.line) ?? 1;
  const suppliedId = typeof input.id === "string" ? input.id.trim() : "";
  const path = typeof input.path === "string" ? input.path.trim() : "";
  return makeComment({
    id: suppliedId.length > 0 ? suppliedId : nextReviewId(),
    path,
    line,
    endLine: validEndLine(input.endLine, line),
    quote: cleanQuote(input.quote),
    note,
    createdAt: cleanTimestamp(input.now, new Date().toISOString()),
    resolved: input.resolved === true,
  });
}

function clampOffset(value: number, length: number): number {
  if (typeof value !== "number" || Number.isNaN(value)) return 0;
  if (value === Number.POSITIVE_INFINITY) return length;
  if (value === Number.NEGATIVE_INFINITY) return 0;
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= length) return length;
  return Math.trunc(value);
}

function countNewlines(text: string, end: number): number {
  let count = 0;
  const limit = Math.min(Math.max(end, 0), text.length);
  for (let index = 0; index < limit; index += 1) {
    if (text.charAt(index) === "\n") count += 1;
  }
  return count;
}

export function lineSelection(
  text: string,
  start: number,
  end: number,
): { line: number; endLine: number; quote: string } {
  const content = typeof text === "string" ? text : "";
  const first = clampOffset(start, content.length);
  const last = clampOffset(end, content.length);
  const from = Math.min(first, last);
  const to = Math.max(first, last);
  const line = 1 + countNewlines(content, from);
  // Offsets are exclusive. A selection that stops right after a newline still
  // belongs to the line it started on, not to the line that newline opens.
  const endOffset = to > from && content.charAt(to - 1) === "\n" ? to - 1 : to;
  const endLine = Math.max(line, 1 + countNewlines(content, endOffset));
  const quote = capText(
    content.slice(from, to).trim(),
    SELECTION_QUOTE_LIMIT,
  );
  return { line, endLine, quote };
}

function normalizeSlashes(path: string): string {
  return path.replace(/\\/g, "/");
}

function compareText(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function compareWithinFile(a: ReviewComment, b: ReviewComment): number {
  return (
    a.line - b.line ||
    compareText(a.createdAt, b.createdAt) ||
    compareText(a.id, b.id)
  );
}

function compareByPath(a: ReviewComment, b: ReviewComment): number {
  return (
    compareText(normalizeSlashes(a.path), normalizeSlashes(b.path)) ||
    compareWithinFile(a, b)
  );
}

export function commentsForPath(
  comments: readonly ReviewComment[],
  path: string,
): ReviewComment[] {
  const target = normalizeSlashes(typeof path === "string" ? path : "");
  return comments
    .filter((comment) => normalizeSlashes(comment.path) === target)
    .sort(compareWithinFile);
}

export function addReviewComment(
  comments: readonly ReviewComment[],
  comment: ReviewComment,
): ReviewComment[] {
  return [...comments, comment].sort(compareByPath);
}

export function setReviewResolved(
  comments: readonly ReviewComment[],
  id: string,
  resolved: boolean,
): ReviewComment[] {
  return comments.map((comment) =>
    comment.id === id ? { ...comment, resolved } : comment,
  );
}

export function removeReviewComment(
  comments: readonly ReviewComment[],
  id: string,
): ReviewComment[] {
  return comments.filter((comment) => comment.id !== id);
}

export function reviewCounts(comments: readonly ReviewComment[]): ReviewCounts {
  let resolved = 0;
  for (const comment of comments) {
    if (comment.resolved) resolved += 1;
  }
  return {
    open: comments.length - resolved,
    resolved,
    total: comments.length,
  };
}

function normalizeRoot(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Workspace-relative path when under root, with slashes normalized either way. */
function workspaceRelative(root: string, path: string): string {
  const target = normalizeSlashes(path);
  if (root.length === 0) return target;
  const rootText = normalizeSlashes(root).replace(/\/+$/, "");
  // A root of "/" stays a complete prefix instead of becoming the empty string.
  const prefix = rootText.length === 0 ? "/" : `${rootText}/`;
  const fold = (value: string) =>
    value.length > 1 && value.charAt(1) === ":"
      ? `${value.charAt(0).toLowerCase()}${value.slice(1)}`
      : value;
  if (fold(target).startsWith(fold(prefix))) {
    return target.slice(prefix.length);
  }
  return target;
}

/** Lenient view used by the report so malformed entries never throw. */
function reportComment(value: unknown): ReviewComment | null {
  if (!isRecord(value)) return null;
  const id = typeof value["id"] === "string" ? value["id"] : "";
  const path = typeof value["path"] === "string" ? value["path"] : "";
  const note = typeof value["note"] === "string" ? value["note"] : "";
  if (id.length === 0 && path.length === 0 && note.length === 0) return null;
  const line = validLine(value["line"]) ?? 1;
  return makeComment({
    id,
    path,
    line,
    endLine: validEndLine(value["endLine"], line),
    quote: cleanQuote(value["quote"]),
    note,
    createdAt: cleanTimestamp(value["createdAt"], DEFAULT_CREATED_AT),
    resolved: value["resolved"] === true,
  });
}

export function formatReviewReport(
  comments: readonly ReviewComment[],
  options: {
    root: string;
    activePath?: string;
    generatedAt?: string;
    includeResolved?: boolean;
  },
): string {
  const opts: Record<string, unknown> = isRecord(options) ? options : {};
  const root = normalizeRoot(opts["root"]);
  const includeResolved = opts["includeResolved"] === true;
  const generatedAt = cleanTimestamp(
    opts["generatedAt"],
    new Date().toISOString(),
  );
  const activeRaw =
    typeof opts["activePath"] === "string" ? opts["activePath"].trim() : "";
  const activeAbsolute =
    activeRaw.length > 0 ? normalizeSlashes(activeRaw) : "";
  const activeDisplay =
    activeAbsolute.length > 0
      ? workspaceRelative(root, activeAbsolute)
      : "";

  const list: ReviewComment[] = [];
  if (Array.isArray(comments)) {
    for (const entry of comments as unknown[]) {
      const comment = reportComment(entry);
      if (comment !== null) list.push(comment);
    }
  }

  const counts = reviewCounts(list);
  const included = includeResolved
    ? list
    : list.filter((comment) => !comment.resolved);

  const lines: string[] = [
    "# Review notes",
    "",
    `Generated: ${generatedAt}`,
    `Workspace root: ${root.length > 0 ? root : "(not set)"}`,
    `Summary: ${counts.open} open · ${counts.resolved} resolved`,
  ];
  if (includeResolved) {
    lines.push("Including resolved comments.");
  } else if (counts.resolved > 0) {
    lines.push(
      `Showing open comments only (${counts.resolved} resolved hidden).`,
    );
  }
  if (activeDisplay.length > 0) {
    lines.push(`Active file: ${activeDisplay}`);
  }
  lines.push("");

  if (included.length === 0) {
    lines.push("No open review comments.", "");
    return lines.join("\n");
  }

  const groups = new Map<string, ReviewComment[]>();
  for (const comment of included) {
    const key = normalizeSlashes(comment.path);
    const bucket = groups.get(key);
    if (bucket) bucket.push(comment);
    else groups.set(key, [comment]);
  }

  const ordered = [...groups.entries()]
    .map(([path, items]) => {
      const display = workspaceRelative(root, path);
      return {
        path,
        display,
        items: [...items].sort(compareWithinFile),
        active:
          activeAbsolute.length > 0 &&
          (activeAbsolute === path || activeDisplay === display),
      };
    })
    .sort(
      (a, b) => compareText(a.display, b.display) || compareText(a.path, b.path),
    );

  for (const group of ordered) {
    lines.push(`## ${group.display}`, "");
    lines.push(`Path: ${group.path}`);
    if (group.active) {
      lines.push("Active file (open in the editor).");
    }
    lines.push("");
    for (const comment of group.items) {
      lines.push(`### ${group.display}:${comment.line}`, "");
      if (comment.endLine !== undefined && comment.endLine > comment.line) {
        lines.push(`Lines: ${comment.line}-${comment.endLine}`, "");
      }
      lines.push(comment.resolved ? "- [x] Resolved" : "- [ ] Open", "");
      if (comment.quote.length > 0) {
        for (const quoted of comment.quote.split("\n")) {
          lines.push(quoted.length > 0 ? `> ${quoted}` : ">");
        }
        lines.push("");
      }
      lines.push(comment.note, "", `Comment id: ${comment.id}`, "");
    }
  }
  return lines.join("\n");
}
