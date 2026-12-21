// Pure Markdown -> HTML body and plain-text renderer used by the standalone
// export. No Node builtins and no external assets: every piece of user text is
// HTML-escaped, raw HTML in the Markdown is never passed through, and unsafe
// URL schemes (javascript:, data:, vbscript:, ...) are dropped in favour of the
// link label.

import { fileUrlForPath, outlineMarkdown, type Heading } from "./markdown";
import { canonicalPath } from "./paths";

/** Escapes `& < > " '` for both text nodes and double-quoted attributes. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Replaces C0 controls and DEL without a control-character regex literal. */
function stripControls(value: string, replacement: string): string {
  let out = "";
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    out += code < 32 || code === 127 ? replacement : value.charAt(index);
  }
  return out;
}

function isAsciiPunctuation(ch: string): boolean {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return (
    (code >= 33 && code <= 47) ||
    (code >= 58 && code <= 64) ||
    (code >= 91 && code <= 96) ||
    (code >= 123 && code <= 126)
  );
}

function countRun(text: string, start: number, ch: string): number {
  let end = start;
  while (end < text.length && text.charAt(end) === ch) end += 1;
  return end - start;
}

function findBacktickClose(text: string, from: number, run: number): number {
  let index = from;
  while (index < text.length) {
    if (text.charAt(index) !== "`") index += 1;
    else {
      const length = countRun(text, index, "`");
      if (length === run) return index;
      index += length;
    }
  }
  return -1;
}

function dirnameOf(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  const index = normalized.lastIndexOf("/");
  return index === -1 ? "" : index === 0 ? "/" : normalized.slice(0, index);
}

function decodeSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

// --- frontmatter -----------------------------------------------------------

type Frontmatter = { body: string; meta: Record<string, string>; lineOffset: number };

function splitFrontmatter(markdown: string): Frontmatter {
  const text = markdown.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const lines = text.split("\n");
  const unfenced: Frontmatter = { body: text, meta: {}, lineOffset: 0 };
  if ((lines[0] ?? "").trimEnd() !== "---") return unfenced;
  let end = -1;
  for (let index = 1; index < lines.length; index += 1) {
    const closing = (lines[index] ?? "").trimEnd();
    if (closing === "---" || closing === "...") { end = index; break; }
  }
  if (end === -1) return unfenced;
  const meta: Record<string, string> = {};
  for (let index = 1; index < end; index += 1) {
    const match = /^([A-Za-z0-9_-]+)[ \t]*:[ \t]*(.*)$/.exec(lines[index] ?? "");
    if (!match) continue;
    let value = (match[2] ?? "").trim();
    const quoted =
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")));
    if (quoted) value = value.slice(1, -1);
    meta[(match[1] ?? "").toLowerCase()] = value;
  }
  return { body: lines.slice(end + 1).join("\n"), meta, lineOffset: end + 1 };
}

// --- block matchers --------------------------------------------------------

type Line = { text: string; line: number };
type Fence = { char: string; length: number; info: string };
type ListItemMatch = { kind: "ul" | "ol"; indent: number; content: string; start: number };

function isBlank(text: string): boolean { return /^[ \t]*$/.test(text); }
function isBlockquoteLine(text: string): boolean { return /^ {0,3}>/.test(text); }
function stripBlockquotePrefix(text: string): string {
  return text.replace(/^ {0,3}> ?/, "");
}

function matchFenceOpen(text: string): Fence | null {
  const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(text);
  if (!match) return null;
  const run = match[1] ?? "";
  const info = (match[2] ?? "").trim();
  if (run.charAt(0) === "`" && info.includes("`")) return null;
  return { char: run.charAt(0), length: run.length, info };
}

function isFenceClose(text: string, fence: { char: string; length: number }): boolean {
  const match = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(text);
  if (!match) return false;
  const run = match[1] ?? "";
  return run.charAt(0) === fence.char && run.length >= fence.length;
}

function matchHeading(text: string): { level: number; raw: string } | null {
  const match = /^ {0,3}(#{1,6})(?:[ \t]+(.*)|[ \t]*)$/.exec(text);
  if (!match) return null;
  const raw = (match[2] ?? "").replace(/[ \t]+#+[ \t]*$/, "").trim();
  return { level: (match[1] ?? "").length, raw };
}

function isHorizontalRule(text: string): boolean {
  return /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/.test(text);
}

function indentWidth(text: string): number {
  let width = 0;
  for (const ch of text) width += ch === "\t" ? 4 : 1;
  return width;
}

function matchListItem(text: string): ListItemMatch | null {
  const match = /^([ \t]*)([-*+]|\d{1,9}[.)])([ \t]+)(.*)$/.exec(text);
  if (!match) return null;
  const indent = indentWidth(match[1] ?? "");
  const marker = match[2] ?? "";
  const content = (match[4] ?? "").trim();
  if (marker === "-" || marker === "*" || marker === "+") {
    return { kind: "ul", indent, content, start: 1 };
  }
  const start = Number.parseInt(marker, 10);
  return { kind: "ol", indent, content, start: Number.isFinite(start) ? start : 1 };
}

// --- tables ----------------------------------------------------------------

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  const cells: string[] = [];
  let current = "";
  let escaped = false;
  let endedWithPipe = false;
  for (let index = 0; index < trimmed.length; index += 1) {
    const ch = trimmed.charAt(index);
    if (escaped) {
      current += ch === "|" ? "|" : `\\${ch}`;
      escaped = false;
      endedWithPipe = false;
      continue;
    }
    if (ch === "\\") {
      escaped = true;
      continue;
    }
    if (ch === "|") {
      cells.push(current.trim());
      current = "";
      endedWithPipe = true;
      continue;
    }
    current += ch;
    endedWithPipe = false;
  }
  if (escaped) current += "\\";
  if (!endedWithPipe || current.trim().length > 0) cells.push(current.trim());
  return cells;
}

type Alignment = "left" | "center" | "right" | null;

function parseAlignments(line: string): Alignment[] | null {
  const trimmed = line.trim();
  if (!trimmed.includes("-") || !trimmed.includes("|")) return null;
  const cells = splitTableRow(trimmed);
  if (cells.length === 0) return null;
  const alignments: Alignment[] = [];
  for (const cell of cells) {
    if (!/^:?-{3,}:?$/.test(cell)) return null;
    const left = cell.startsWith(":");
    const right = cell.endsWith(":");
    alignments.push(left && right ? "center" : right ? "right" : left ? "left" : null);
  }
  return alignments;
}

function isTableStart(lines: readonly Line[], index: number): boolean {
  const header = lines[index]?.text ?? "";
  if (!header.includes("|")) return false;
  const separator = lines[index + 1]?.text ?? "";
  return parseAlignments(separator) !== null && splitTableRow(header).length > 0;
}

function isTableSeparatorLine(text: string): boolean {
  if (!text.includes("-")) return false;
  const cells = splitTableRow(text);
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

// --- link / autolink / wiki / emphasis syntax ------------------------------

type ParsedLink = { label: string; url: string; title?: string; end: number };

function parseLinkAt(text: string, start: number): ParsedLink | null {
  if (text.charAt(start) !== "[") return null;
  let index = start + 1;
  let depth = 1;
  while (index < text.length) {
    const ch = text.charAt(index);
    if (ch === "\\" && index + 1 < text.length) {
      index += 2;
      continue;
    }
    if (ch === "`") {
      const run = countRun(text, index, "`");
      const close = findBacktickClose(text, index + run, run);
      index = close === -1 ? index + run : close + run;
      continue;
    }
    if (ch === "[") depth += 1;
    else if (ch === "]" && --depth === 0) break;
    index += 1;
  }
  if (depth !== 0 || text.charAt(index) !== "]") return null;
  const labelEnd = index;
  if (text.charAt(labelEnd + 1) !== "(") return null;
  const label = text.slice(start + 1, labelEnd);
  let cursor = labelEnd + 2;
  while (text.charAt(cursor) === " " || text.charAt(cursor) === "\t") cursor += 1;

  let url = "";
  if (text.charAt(cursor) === "<") {
    cursor += 1;
    const urlStart = cursor;
    while (cursor < text.length) {
      const ch = text.charAt(cursor);
      if (ch === "\\" && cursor + 1 < text.length) cursor += 2;
      else if (ch === ">") break;
      else if (ch === "<" || ch === "\n" || ch === "\r") return null;
      else cursor += 1;
    }
    if (text.charAt(cursor) !== ">") return null;
    url = text.slice(urlStart, cursor).replace(/\\([\\()<> ])/g, "$1");
    cursor += 1;
  } else {
    const urlStart = cursor;
    let parens = 0;
    while (cursor < text.length) {
      const ch = text.charAt(cursor);
      if (ch === "\\" && cursor + 1 < text.length) cursor += 2;
      else if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") break;
      else if (ch === "(") {
        parens += 1;
        cursor += 1;
      } else if (ch === ")") {
        if (parens === 0) break;
        parens -= 1;
        cursor += 1;
      } else cursor += 1;
    }
    url = text.slice(urlStart, cursor).replace(/\\([\\()<> ])/g, "$1");
  }
  const afterUrl = cursor;
  while (text.charAt(cursor) === " " || text.charAt(cursor) === "\t") cursor += 1;
  let title: string | undefined;
  if (text.charAt(cursor) !== ")") {
    if (cursor === afterUrl) return null;
    const quote = text.charAt(cursor);
    const closer = quote === "(" ? ")" : quote;
    if (closer !== '"' && closer !== "'" && closer !== ")") return null;
    cursor += 1;
    let value = "";
    let closed = false;
    while (cursor < text.length) {
      const ch = text.charAt(cursor);
      if (ch === "\\" && cursor + 1 < text.length) {
        value += text.charAt(cursor + 1);
        cursor += 2;
        continue;
      }
      if (ch === closer) {
        cursor += 1;
        closed = true;
        break;
      }
      value += ch;
      cursor += 1;
    }
    if (!closed) return null;
    title = value;
    while (text.charAt(cursor) === " " || text.charAt(cursor) === "\t") cursor += 1;
    if (text.charAt(cursor) !== ")") return null;
  }
  return title !== undefined
    ? { label, url, title, end: cursor + 1 }
    : { label, url, end: cursor + 1 };
}

function parseWikiLinkAt(text: string, start: number): { label: string; end: number } | null {
  if (text.charAt(start) !== "[" || text.charAt(start + 1) !== "[") return null;
  const close = text.indexOf("]]", start + 2);
  if (close === -1) return null;
  const inner = text.slice(start + 2, close);
  if (!inner.trim() || /[\r\n[\]]/.test(inner)) return null;
  const bar = inner.indexOf("|");
  const target = (bar === -1 ? inner : inner.slice(0, bar)).trim();
  const label = (bar === -1 ? "" : inner.slice(bar + 1).trim()) || target;
  return label ? { label, end: close + 2 } : null;
}

type AutoMatch = { href: string; label: string; end: number };
const EMAIL_AUTOLINK = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;

function parseAutolinkAt(text: string, start: number): AutoMatch | null {
  const close = text.indexOf(">", start + 1);
  if (close === -1) return null;
  const inner = text.slice(start + 1, close);
  if (!inner || /[\s<>]/.test(inner)) return null;
  if (/^https?:\/\/[^<>]+$/i.test(inner) || /^mailto:[^<>]+$/i.test(inner)) {
    return { href: inner, label: inner, end: close + 1 };
  }
  return EMAIL_AUTOLINK.test(inner)
    ? { href: `mailto:${inner}`, label: inner, end: close + 1 }
    : null;
}

type EmphasisMatch = { kind: "em" | "strong" | "strong-em"; inner: string; end: number };

function isWordChar(ch: string): boolean {
  return ch !== "" && /[\p{L}\p{N}]/u.test(ch);
}

function matchEmphasis(text: string, start: number): EmphasisMatch | null {
  const marker = text.charAt(start);
  if (marker !== "*" && marker !== "_") return null;
  const run = countRun(text, start, marker);
  if (run > 3) return null;
  const afterOpen = text.charAt(start + run);
  if (!afterOpen || /\s/.test(afterOpen)) return null;
  if (marker === "_" && isWordChar(text.charAt(start - 1))) return null;
  let pos = start + run + 1;
  while (pos < text.length) {
    if (text.charAt(pos) !== marker) { pos += 1; continue; }
    const closeRun = countRun(text, pos, marker);
    const before = text.charAt(pos - 1);
    const after = text.charAt(pos + run);
    const usable =
      closeRun === run && before !== "" && !/\s/.test(before) &&
      (marker !== "_" || !isWordChar(after));
    if (usable && pos > start + run) {
      return {
        kind: run === 1 ? "em" : run === 2 ? "strong" : "strong-em",
        inner: text.slice(start + run, pos),
        end: pos + run,
      };
    }
    pos += closeRun;
  }
  return null;
}

function matchStrikethrough(text: string, start: number): { inner: string; end: number } | null {
  if (text.charAt(start) !== "~" || text.charAt(start + 1) !== "~") return null;
  const afterOpen = text.charAt(start + 2);
  if (!afterOpen || afterOpen === "~" || /\s/.test(afterOpen)) return null;
  for (let pos = start + 3; pos < text.length - 1; pos += 1) {
    if (text.charAt(pos) === "~" && text.charAt(pos + 1) === "~") {
      const before = text.charAt(pos - 1);
      if (before !== "" && !/\s/.test(before)) {
        return { inner: text.slice(start + 2, pos), end: pos + 2 };
      }
    }
  }
  return null;
}

// --- links and inline rendering --------------------------------------------

type InlineContext = { sourcePath?: string };
type InlineMode = "html" | "plain";

/**
 * Resolves a Markdown link/image destination. Returns the href/src to emit or
 * null when the destination must be dropped (empty, javascript:/data:/etc.).
 * Local relative targets become `file://` URLs only when `sourcePath` is known.
 */
function resolveTargetUrl(
  raw: string,
  sourcePath: string | undefined,
): string | null {
  const compact = stripControls(raw, "").trim();
  if (!compact) return null;
  const lower = compact.toLowerCase();
  if (lower.startsWith("#")) return compact;
  if (/^https?:\/\//.test(lower) || /^mailto:/.test(lower)) return compact;
  if (lower.startsWith("//")) return null;
  const drivePath = /^[a-z]:[\\/]/.test(lower);
  const isFileUrl = lower.startsWith("file://");
  if (!drivePath && !isFileUrl && /^[a-z][a-z0-9+.-]*:/.test(lower)) {
    return null;
  }
  if (isFileUrl) {
    let rest = compact.slice("file://".length);
    let hash = "";
    const hashIndex = rest.indexOf("#");
    if (hashIndex !== -1) {
      hash = rest.slice(hashIndex);
      rest = rest.slice(0, hashIndex);
    }
    if (/^\/[a-z]:[\\/]/i.test(rest)) rest = rest.slice(1);
    return `${fileUrlForPath(canonicalPath(decodeSafe(rest), ""))}${hash}`;
  }
  if (!sourcePath) return drivePath ? null : compact;
  const normalized = drivePath ? compact : compact.replace(/\\/g, "/");
  const hashIndex = normalized.indexOf("#");
  const pathPart = hashIndex === -1 ? normalized : normalized.slice(0, hashIndex);
  const hash = hashIndex === -1 ? "" : normalized.slice(hashIndex);
  const resolved = canonicalPath(decodeSafe(pathPart), dirnameOf(sourcePath));
  return `${fileUrlForPath(resolved)}${hash}`;
}

const ALT_ESCAPE = /\\([\\`*_{}[\]()#+\-.!~|>])/g;

function attr(name: string, value: string | undefined): string {
  return value ? ` ${name}="${escapeHtml(value)}"` : "";
}

function renderImage(link: ParsedLink, ctx: InlineContext, mode: InlineMode): string {
  const alt = link.label.replace(ALT_ESCAPE, "$1");
  if (mode === "plain") return alt;
  const src = resolveTargetUrl(link.url, ctx.sourcePath);
  if (src === null) return escapeHtml(alt);
  return `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}"${attr("title", link.title)}>`;
}

function renderLink(link: ParsedLink, ctx: InlineContext, mode: InlineMode): string {
  const label = walkInline(link.label, ctx, mode);
  const href = resolveTargetUrl(link.url, ctx.sourcePath);
  if (href === null) return label;
  if (mode === "plain") return `${label} (${href})`;
  return `<a href="${escapeHtml(href)}"${attr("title", link.title)}>${label}</a>`;
}

/** Inline Markdown walker: emits escaped HTML or plain text for the same syntax. */
function walkInline(text: string, ctx: InlineContext, mode: InlineMode): string {
  const html = mode === "html";
  let out = "";
  let index = 0;
  while (index < text.length) {
    const ch = text.charAt(index);
    if (ch === "\\" && index + 1 < text.length && isAsciiPunctuation(text.charAt(index + 1))) {
      const next = text.charAt(index + 1);
      out += html ? escapeHtml(next) : next;
      index += 2;
      continue;
    }
    if (ch === "`") {
      const run = countRun(text, index, "`");
      const close = findBacktickClose(text, index + run, run);
      if (close !== -1) {
        let code = text.slice(index + run, close);
        if (code.length >= 2 && code.startsWith(" ") && code.endsWith(" ") && code.trim()) {
          code = code.slice(1, -1);
        }
        out += html ? `<code>${escapeHtml(code)}</code>` : code;
        index = close + run;
        continue;
      }
      out += "`".repeat(run);
      index += run;
      continue;
    }
    if (ch === "!" && text.charAt(index + 1) === "[") {
      const image = parseLinkAt(text, index + 1);
      if (image) {
        out += renderImage(image, ctx, mode);
        index = image.end;
        continue;
      }
      out += "!";
      index += 1;
      continue;
    }
    if (ch === "[") {
      if (text.charAt(index + 1) === "[") {
        const wiki = parseWikiLinkAt(text, index);
        if (wiki) {
          out += html
            ? `<span class="wiki-link">${escapeHtml(wiki.label)}</span>`
            : wiki.label;
          index = wiki.end;
          continue;
        }
      }
      const link = parseLinkAt(text, index);
      if (link) {
        out += renderLink(link, ctx, mode);
        index = link.end;
        continue;
      }
      out += "[";
      index += 1;
      continue;
    }
    if (ch === "<") {
      const auto = parseAutolinkAt(text, index);
      if (auto) {
        out += html
          ? `<a href="${escapeHtml(auto.href)}">${escapeHtml(auto.label)}</a>`
          : auto.label;
        index = auto.end;
        continue;
      }
      out += html ? "&lt;" : "<";
      index += 1;
      continue;
    }
    if (ch === "*" || ch === "_") {
      const emphasis = matchEmphasis(text, index);
      if (emphasis) {
        const inner = walkInline(emphasis.inner, ctx, mode);
        if (!html) out += inner;
        else if (emphasis.kind === "em") out += `<em>${inner}</em>`;
        else if (emphasis.kind === "strong") out += `<strong>${inner}</strong>`;
        else out += `<strong><em>${inner}</em></strong>`;
        index = emphasis.end;
        continue;
      }
      out += ch;
      index += 1;
      continue;
    }
    if (ch === "~") {
      const strike = matchStrikethrough(text, index);
      if (strike) {
        const inner = walkInline(strike.inner, ctx, mode);
        out += html ? `<del>${inner}</del>` : inner;
        index = strike.end;
        continue;
      }
      out += ch;
      index += 1;
      continue;
    }
    out += html ? escapeHtml(ch) : ch;
    index += 1;
  }
  return out;
}

function renderInline(text: string, ctx: InlineContext): string { return walkInline(text, ctx, "html"); }
function inlineToPlain(text: string): string { return walkInline(text, {}, "plain"); }

// --- heading slugs ---------------------------------------------------------

export function safeOutline(markdown: string): Heading[] {
  try { return outlineMarkdown(markdown); } catch { return []; }
}

export function normalizeHeadingText(text: string): string {
  return inlineToPlain(text).replace(/\s+/g, " ").trim();
}

function fallbackSlug(raw: string, used: Set<string>): string {
  const base = normalizeHeadingText(raw).normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9\s-]/g, "").trim().replace(/[\s-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "section";
  let slug = base;
  let suffix = 2;
  while (used.has(slug)) { slug = `${base}-${suffix}`; suffix += 1; }
  used.add(slug);
  return slug;
}

type SlugFor = (level: number, raw: string, sourceLine: number, nested: boolean) => string;

/**
 * Matches rendered ATX headings to `outlineMarkdown` entries so heading ids and
 * TOC hrefs agree. Outline lines are 1-based from the top of the original file;
 * text matching plus a sequential fallback cover a shifted offset.
 */
function createSlugger(outline: readonly Heading[], lineOffset: number): SlugFor {
  const claimed = new Set<number>();
  const used = new Set<string>();
  let cursor = 0;
  const claim = (index: number): string => {
    claimed.add(index);
    const slug = outline[index]?.slug ?? "";
    used.add(slug);
    return slug;
  };
  const textMatches = (heading: Heading, plain: string): boolean => {
    const headingText = (heading.text ?? "").replace(/\s+/g, " ").trim();
    if (!headingText) return plain === "";
    return plain === headingText || plain === normalizeHeadingText(headingText);
  };
  const find = (predicate: (heading: Heading) => boolean, from = 0): number => {
    for (let index = from; index < outline.length; index += 1) {
      const heading = outline[index];
      if (heading && !claimed.has(index) && predicate(heading)) return index;
    }
    return -1;
  };
  return (level, raw, sourceLine, nested) => {
    const plain = normalizeHeadingText(raw);
    // Every plausible line convention: 1-based from the file top (outline's
    // contract), 0-based, and relative to the body after frontmatter.
    const targets = [sourceLine + 1, sourceLine, sourceLine + 1 - lineOffset, sourceLine - lineOffset];
    for (const target of targets) {
      const hit = find((h) => h.level === level && h.line === target && textMatches(h, plain));
      if (hit !== -1) return claim(hit);
    }
    if (!nested) {
      for (const target of targets) {
        const hit = find((h) => h.level === level && h.line === target);
        if (hit !== -1) return claim(hit);
      }
      const hit = find((h) => h.level === level && textMatches(h, plain), cursor);
      if (hit !== -1) {
        cursor = hit + 1;
        return claim(hit);
      }
    }
    return fallbackSlug(raw, used);
  };
}

// --- block rendering -------------------------------------------------------

type ParseContext = InlineContext & { slugFor: SlugFor };

function renderTable(
  header: readonly string[],
  alignments: readonly Alignment[],
  rows: readonly (readonly string[])[],
  ctx: InlineContext,
): string {
  const columns = header.length;
  const alignAttr = (index: number) => {
    const alignment = alignments[index];
    return alignment ? ` align="${alignment}"` : "";
  };
  const cells = (tag: "th" | "td", row: readonly string[]) =>
    Array.from({ length: columns }, (_, index) =>
      `<${tag}${alignAttr(index)}>${renderInline(row[index] ?? "", ctx)}</${tag}>`).join("");
  const parts = ["<table>", "<thead>", `<tr>${cells("th", header)}</tr>`, "</thead>"];
  if (rows.length > 0) {
    parts.push("<tbody>", ...rows.map((row) => `<tr>${cells("td", row)}</tr>`), "</tbody>");
  }
  parts.push("</table>");
  return parts.join("\n");
}

type ListEntry = { text: string; extra: string[] };

function parseList(lines: readonly Line[], start: number, ctx: ParseContext): { html: string; next: number } {
  const first = matchListItem(lines[start]?.text ?? "");
  if (!first) return { html: "", next: start + 1 };
  const kind = first.kind;
  const baseIndent = first.indent;
  const items: ListEntry[] = [];
  let current: ListEntry | null = null;
  let index = start;
  while (index < lines.length) {
    const line = lines[index];
    if (!line) break;
    const text = line.text;
    if (isBlank(text)) {
      let lookahead = index + 1;
      while (lookahead < lines.length && isBlank(lines[lookahead]?.text ?? "")) lookahead += 1;
      const next = matchListItem(lines[lookahead]?.text ?? "");
      if (next && (next.indent > baseIndent || (next.indent >= baseIndent && next.kind === kind))) {
        index = lookahead;
        continue;
      }
      break;
    }
    const item = matchListItem(text);
    if (item) {
      if (item.indent > baseIndent) {
        const sub = parseList(lines, index, ctx);
        if (current) current.extra.push(sub.html);
        index = sub.next;
        continue;
      }
      if (item.indent < baseIndent || item.kind !== kind) break;
      current = { text: item.content, extra: [] };
      items.push(current);
      index += 1;
      continue;
    }
    if (!current) break;
    if (indentWidth(/^[ \t]*/.exec(text)?.[0] ?? "") <= baseIndent) break;
    const continuation = text.trim();
    current.text = current.text ? `${current.text} ${continuation}` : continuation;
    index += 1;
  }
  const renderedItems = items.map((entry) => {
    const lead = renderInline(entry.text, ctx);
    return entry.extra.length === 0
      ? `<li>${lead}</li>`
      : `<li>${lead}\n${entry.extra.join("\n")}\n</li>`;
  });
  const tag = kind === "ul" ? "ul" : "ol";
  const startAttr = kind === "ol" && first.start !== 1 ? ` start="${first.start}"` : "";
  return { html: `<${tag}${startAttr}>\n${renderedItems.join("\n")}\n</${tag}>`, next: index };
}

function renderBlocks(
  lines: readonly Line[],
  ctx: ParseContext,
  nested: boolean,
): string {
  const out: string[] = [];
  let index = 0;
  while (index < lines.length) {
    const current = lines[index];
    if (!current) break;
    const text = current.text;
    if (isBlank(text)) {
      index += 1;
      continue;
    }
    const fence = matchFenceOpen(text);
    if (fence) {
      const codeLines: string[] = [];
      index += 1;
      while (index < lines.length) {
        const line = lines[index];
        if (!line) break;
        if (isFenceClose(line.text, fence)) {
          index += 1;
          break;
        }
        codeLines.push(line.text);
        index += 1;
      }
      const info = fence.info.split(/\s+/)[0] ?? "";
      const language = info.replace(/[^A-Za-z0-9_+-]/g, "");
      const className = language ? ` class="language-${language}"` : "";
      out.push(`<pre><code${className}>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
      continue;
    }
    const heading = matchHeading(text);
    if (heading) {
      const slug = ctx.slugFor(heading.level, heading.raw, current.line, nested);
      out.push(
        `<h${heading.level} id="${escapeHtml(slug)}">${renderInline(heading.raw, ctx)}</h${heading.level}>`,
      );
      index += 1;
      continue;
    }
    if (isHorizontalRule(text)) {
      out.push("<hr>");
      index += 1;
      continue;
    }
    if (isBlockquoteLine(text)) {
      const inner: Line[] = [];
      while (index < lines.length && isBlockquoteLine(lines[index]?.text ?? "")) {
        const line = lines[index];
        if (!line) break;
        inner.push({ text: stripBlockquotePrefix(line.text), line: line.line });
        index += 1;
      }
      const innerHtml = renderBlocks(inner, ctx, true);
      out.push(
        innerHtml ? `<blockquote>\n${innerHtml}\n</blockquote>` : "<blockquote></blockquote>",
      );
      continue;
    }
    if (isTableStart(lines, index)) {
      const header = splitTableRow(text);
      const alignments = parseAlignments(lines[index + 1]?.text ?? "") ?? [];
      index += 2;
      const rows: string[][] = [];
      while (index < lines.length) {
        const line = lines[index];
        if (!line) break;
        const rowText = line.text;
        if (
          isBlank(rowText) ||
          !rowText.includes("|") ||
          matchFenceOpen(rowText) ||
          matchHeading(rowText) ||
          isBlockquoteLine(rowText) ||
          isHorizontalRule(rowText)
        ) {
          break;
        }
        rows.push(splitTableRow(rowText));
        index += 1;
      }
      out.push(renderTable(header, alignments, rows, ctx));
      continue;
    }
    if (matchListItem(text)) {
      const list = parseList(lines, index, ctx);
      out.push(list.html);
      index = list.next;
      continue;
    }
    const paragraph: string[] = [text.trim()];
    index += 1;
    while (index < lines.length) {
      const next = lines[index];
      if (!next) break;
      const nextText = next.text;
      if (
        isBlank(nextText) ||
        matchFenceOpen(nextText) ||
        matchHeading(nextText) ||
        isHorizontalRule(nextText) ||
        isBlockquoteLine(nextText) ||
        matchListItem(nextText) ||
        isTableStart(lines, index)
      ) {
        break;
      }
      paragraph.push(nextText.trim());
      index += 1;
    }
    out.push(`<p>${renderInline(paragraph.join("\n"), ctx)}</p>`);
  }
  return out.join("\n");
}

// --- markdownToHtml --------------------------------------------------------

function deriveTitle(
  requested: string | undefined,
  outline: readonly Heading[],
  meta: Record<string, string>,
): string {
  const explicit = typeof requested === "string" ? requested.trim() : "";
  if (explicit) return explicit;
  const heading = outline.find((entry) => entry.level === 1);
  if (heading) {
    const text = normalizeHeadingText(heading.text);
    if (text) return text;
  }
  return (meta.title ?? "").trim() || "Untitled";
}

/**
 * Converts Markdown to an HTML body fragment plus the resolved document title.
 * Headings get the same ids as `outlineMarkdown` slugs so in-page links work.
 */
export function markdownToHtml(
  markdown: string,
  options?: { sourcePath?: string; title?: string },
): { body: string; title: string } {
  const source = typeof markdown === "string" ? markdown : String(markdown ?? "");
  const frontmatter = splitFrontmatter(source);
  const outline = safeOutline(source);
  const lines: Line[] = frontmatter.body
    .split("\n")
    .map((text, index) => ({ text, line: index + frontmatter.lineOffset }));
  const slugFor = createSlugger(outline, frontmatter.lineOffset);
  const ctx: ParseContext = { sourcePath: options?.sourcePath, slugFor };
  return {
    body: renderBlocks(lines, ctx, false),
    title: deriveTitle(options?.title, outline, frontmatter.meta),
  };
}

// --- plain text ------------------------------------------------------------

function tableRowToPlain(text: string): string {
  return splitTableRow(text)
    .map((cell) => inlineToPlain(cell).trim())
    .join("  ")
    .trim();
}

/**
 * Strips Markdown syntax for clipboard/report use: frontmatter, fence lines,
 * heading/list/blockquote markers and emphasis are removed, links become
 * `label (url)`, and extra blank lines collapse. Never throws.
 */
export function markdownToPlainText(markdown: string): string {
  try {
    const source =
      typeof markdown === "string" ? markdown : String(markdown ?? "");
    const frontmatter = splitFrontmatter(source);
    const out: string[] = [];
    let fence: { char: string; length: number } | null = null;
    for (const rawLine of frontmatter.body.split("\n")) {
      const line = rawLine.replace(/[ \t]+$/, "");
      if (fence) {
        if (isFenceClose(line, fence)) fence = null;
        else out.push(rawLine);
        continue;
      }
      const open = matchFenceOpen(line);
      if (open) {
        fence = { char: open.char, length: open.length };
        continue;
      }
      if (isBlank(line)) {
        out.push("");
        continue;
      }
      if (isHorizontalRule(line)) continue;

      let text = line;
      while (isBlockquoteLine(text)) text = stripBlockquotePrefix(text);
      text = text.replace(/[ \t]+$/, "");
      if (isBlank(text)) {
        out.push("");
        continue;
      }
      if (isTableSeparatorLine(text)) continue;
      if (/^[ \t]*\|/.test(text)) {
        out.push(tableRowToPlain(text));
        continue;
      }
      const heading = matchHeading(text);
      if (heading) {
        out.push(inlineToPlain(heading.raw));
        continue;
      }
      text = text.replace(/^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+/, "");
      out.push(inlineToPlain(text));
    }
    // Any surviving fence-marker prefix (indented or nested in code) loses its
    // marker run, so plain output never starts a line with ``` or ~~~.
    const cleaned = out
      .join("\n")
      .split("\n")
      .map((line) => line.replace(/^([ \t]*)(?:`{3,}|~{3,})/, "$1"));
    return cleaned
      .join("\n")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  } catch {
    return typeof markdown === "string" ? markdown : "";
  }
}
