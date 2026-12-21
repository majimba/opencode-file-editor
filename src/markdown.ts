// Markdown helpers for the window half of the plugin: outline extraction, link
// rewriting for the preview, and local link extraction. Pure string work only —
// the browser bundle swaps Node builtins for an inert stub, so path math goes
// through ./paths instead of node:path.

import { canonicalPath } from "./paths";

export type Heading = { level: number; text: string; line: number; slug: string };

export type ExtractedLink = {
  kind: "markdown" | "wiki";
  label: string;
  target: string;
  path: string;
  anchor?: string;
  line: number;
};

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
const ATX_HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*)|[ \t]*)$/;
// `[id]: destination "optional title"` on one line. Bare destinations cannot
// contain whitespace; angle-bracketed ones can.
const REF_DEFINITION =
  /^( {0,3}\[([^\]\r\n]+)\]:[ \t]*)(<[^>\r\n]*>|[^\s]+)([ \t]*(?:"[^"\r\n]*"|'[^'\r\n]*'|\([^)\r\n]*\))?[ \t]*)$/;

/** GitHub-style heading slug, folded to ASCII [a-z0-9-] with no edge hyphens. */
export function slugifyHeading(text: string): string {
  return (text ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/[\s-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function matchFenceOpen(line: string): { char: string; length: number } | null {
  const match = FENCE_OPEN.exec(line);
  if (!match) return null;
  const run = match[1] ?? "";
  const info = match[2] ?? "";
  // CommonMark: a backtick fence's info string may not contain a backtick.
  if (run.startsWith("`") && info.includes("`")) return null;
  return { char: run.charAt(0), length: run.length };
}

function stripInlineFormatting(input: string): string {
  // Protect code spans first so brackets inside them stay literal.
  const codeSpans: string[] = [];
  let text = input.replace(
    /(`+)([\s\S]*?)\1/g,
    (_match, _fence: string, code: string) => {
      const index = codeSpans.length;
      codeSpans.push(code.trim());
      return `\uE000${index}\uE001`;
    },
  );

  // Images -> alt text, wiki links -> label, inline/reference links -> label.
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1");
  text = text.replace(/\[\[([^\]\r\n]+)\]\]/g, (_match, inner: string) => {
    const bar = inner.indexOf("|");
    if (bar !== -1) {
      const label = inner.slice(bar + 1).trim();
      return label || inner.slice(0, bar).trim();
    }
    return inner.trim();
  });
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  text = text.replace(/\[([^\]]+)\]\[[^\]]*\]/g, "$1");
  // Autolinks keep the URL; other HTML tags are dropped.
  text = text.replace(/<((?:https?|mailto|ftp):[^>\s]+)>/gi, "$1");
  text = text.replace(/<\/?[A-Za-z][^>]*>/g, "");
  // Emphasis markers and backticks; intraword underscores (snake_case) stay.
  text = text.replace(/[*~]+/g, "");
  for (let pass = 0; pass < 2; pass += 1)
    text = text.replace(
      /(^|[^\w])_+([^_\n]+?)_+(?=$|[^\w])/g,
      "$1$2",
    );
  text = text.replace(/`/g, "");
  text = text.replace(/\\([\\`*_{}[\]()#+.!|>~-])/g, "$1");
  // Put code span contents back and collapse whitespace for display.
  text = text.replace(
    /\uE000(\d+)\uE001/g,
    (_match, digits: string) => codeSpans[Number(digits)] ?? "",
  );
  return text.replace(/\s+/g, " ").trim();
}

/** ATX headings outside YAML frontmatter and fenced code blocks. */
export function outlineMarkdown(text: string): Heading[] {
  const lines = (text ?? "").split(/\r\n|\n|\r/);
  const first = (lines[0] ?? "").replace(/^\uFEFF/, "").trimEnd();
  let start = 0;
  if (first === "---") {
    for (let index = 1; index < lines.length; index += 1) {
      const closing = (lines[index] ?? "").trimEnd();
      if (closing === "---" || closing === "...") {
        start = index + 1;
        break;
      }
    }
  }

  const headings: Heading[] = [];
  const used = new Set<string>();
  const counts = new Map<string, number>();
  let fence: { char: string; length: number } | null = null;
  for (let index = start; index < lines.length; index += 1) {
    const raw = lines[index] ?? "";
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (fence) {
      const close = FENCE_CLOSE.exec(line);
      if (close) {
        const run = close[1] ?? "";
        if (run.charAt(0) === fence.char && run.length >= fence.length)
          fence = null;
      }
      continue;
    }
    const open = matchFenceOpen(line);
    if (open) {
      fence = open;
      continue;
    }
    const match = ATX_HEADING.exec(line);
    if (!match) continue;
    const level = (match[1] ?? "").length;
    const rawText = (match[2] ?? "")
      .replace(/[ \t]+#+[ \t]*$/, "")
      .trim();
    const display = stripInlineFormatting(rawText);
    const base = slugifyHeading(display) || "section";
    let slug = base;
    if (used.has(slug)) {
      let suffix = counts.get(base) ?? 1;
      while (used.has(`${base}-${suffix}`)) suffix += 1;
      slug = `${base}-${suffix}`;
      counts.set(base, suffix + 1);
    } else {
      counts.set(base, 1);
    }
    used.add(slug);
    headings.push({ level, text: display, line: index + 1, slug });
  }
  return headings;
}

function encodeFileUrlPath(path: string): string {
  return path
    .replace(/%/g, "%25")
    .replace(/ /g, "%20")
    .replace(/#/g, "%23")
    .replace(/\?/g, "%3F")
    .replace(/\(/g, "%28")
    .replace(/\)/g, "%29");
}

/**
 * `file://` URL that `hrefPath` in links.ts can decode back to the same path.
 * `%` is encoded first so an existing escape-looking filename stays literal.
 */
export function fileUrlForPath(absPath: string): string {
  const normalized = (absPath ?? "").replace(/\\/g, "/");
  const encoded = encodeFileUrlPath(normalized);
  if (/^[A-Za-z]:\//.test(encoded)) return `file:///${encoded}`;
  if (encoded.startsWith("/")) return `file://${encoded}`;
  // `~/...` (and any relative path): no invented leading slash, so hrefPath
  // slicing off `file://` recovers the original string.
  return `file://${encoded}`;
}

export function wikiHref(absPath: string, anchor?: string): string {
  const encoded = encodeURIComponent(absPath ?? "");
  return `wiki:${encoded}${anchor ? `#${anchor}` : ""}`;
}

export function parseWikiHref(
  href: string,
): { path: string; anchor?: string } | null {
  if (typeof href !== "string" || !href.startsWith("wiki:")) return null;
  const rest = href.slice("wiki:".length);
  const hash = rest.indexOf("#");
  const encodedPath = hash === -1 ? rest : rest.slice(0, hash);
  const anchor = hash === -1 ? "" : rest.slice(hash + 1);
  let path: string;
  try {
    path = decodeURIComponent(encodedPath);
  } catch {
    path = encodedPath;
  }
  return anchor ? { path, anchor } : { path };
}

/** Directory part of a slash- or backslash-separated path. */
export function dirnameOf(path: string): string {
  const normalized = (path ?? "").replace(/\\/g, "/");
  const index = normalized.lastIndexOf("/");
  if (index === -1) return "";
  if (index === 0) return "/";
  return normalized.slice(0, index);
}

function extensionOf(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  const base = normalized.slice(normalized.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  return dot <= 0 ? "" : base.slice(dot + 1);
}

function isExternalScheme(value: string): boolean {
  // Windows drive paths (`C:/...`) look like schemes but are local files.
  if (/^[A-Za-z]:[\\/]/.test(value)) return false;
  return /^[A-Za-z][A-Za-z0-9+.-]*:/.test(value);
}

function targetResult(
  path: string,
  anchor: string,
  external: boolean,
): { path: string; anchor?: string; external: boolean } {
  return anchor ? { path, anchor, external } : { path, external };
}

/**
 * Resolve a Markdown or wiki link destination against the directory of
 * `fromFile`. `file://` is treated as local; other URI schemes stay external.
 */
export function resolveDocTarget(
  target: string,
  fromFile: string,
): { path: string; anchor?: string; external: boolean } {
  let value = (target ?? "").trim();
  if (value.length >= 2 && value.startsWith("<") && value.endsWith(">"))
    value = value.slice(1, -1).trim();
  const hash = value.indexOf("#");
  const rawPath = hash === -1 ? value : value.slice(0, hash);
  const anchor = hash === -1 ? "" : value.slice(hash + 1);

  if (!rawPath) return targetResult("", anchor, false);

  if (/^file:\/\//i.test(rawPath)) {
    const stripped = rawPath.slice("file://".length);
    let decoded = stripped;
    try {
      decoded = decodeURIComponent(stripped);
    } catch {
      decoded = stripped;
    }
    const windows = /^\/[A-Za-z]:[\\/]/.test(decoded);
    const local = windows ? decoded.slice(1) : decoded;
    return targetResult(canonicalPath(local, ""), anchor, false);
  }

  if (isExternalScheme(rawPath))
    return targetResult(rawPath, anchor, true);

  let local = rawPath;
  try {
    // Unescapes %20 (and other percent escapes); a lone `%` stays literal.
    local = decodeURIComponent(rawPath);
  } catch {
    local = rawPath;
  }
  // `~/...` is kept as-is: canonicalPath treats a leading `~` as absolute and
  // leaves expansion for the main process to resolve against the home folder.
  const resolved = canonicalPath(local, dirnameOf(fromFile));
  return targetResult(resolved, anchor, false);
}

// --- inline scanner -------------------------------------------------------

function isEscapable(ch: string): boolean {
  if (ch === "") return false;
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

/** Index just past a code span starting at `start`, or past the opener run. */
function skipCodeSpan(text: string, start: number): number {
  const open = countRun(text, start, "`");
  let index = start + open;
  while (index < text.length) {
    if (text.charAt(index) === "`") {
      const run = countRun(text, index, "`");
      if (run === open) return index + run;
      index += run;
    } else {
      index += 1;
    }
  }
  return start + open;
}

type ParsedInlineLink = {
  labelStart: number;
  labelEnd: number;
  destStart: number;
  destEnd: number;
  end: number;
};

/** Parse `[label](dest "title")` starting at the opening `[`. */
function parseInlineLinkAt(
  text: string,
  start: number,
): ParsedInlineLink | null {
  if (text.charAt(start) !== "[") return null;
  const labelStart = start + 1;
  let index = start + 1;
  let depth = 1;
  while (index < text.length) {
    const ch = text.charAt(index);
    if (ch === "\\" && index + 1 < text.length) {
      index += 2;
      continue;
    }
    if (ch === "`") {
      index = skipCodeSpan(text, index);
      continue;
    }
    if (ch === "[") {
      depth += 1;
      index += 1;
      continue;
    }
    if (ch === "]") {
      depth -= 1;
      if (depth === 0) break;
      index += 1;
      continue;
    }
    index += 1;
  }
  if (depth !== 0 || index >= text.length || text.charAt(index) !== "]")
    return null;
  const labelEnd = index;
  if (text.charAt(index + 1) !== "(") return null;

  let cursor = index + 2;
  while (
    cursor < text.length &&
    (text.charAt(cursor) === " " || text.charAt(cursor) === "\t")
  )
    cursor += 1;

  let destStart = cursor;
  let destEnd = cursor;
  if (text.charAt(cursor) === "<") {
    cursor += 1;
    destStart = cursor;
    while (cursor < text.length) {
      const ch = text.charAt(cursor);
      if (ch === "\\" && cursor + 1 < text.length) {
        cursor += 2;
        continue;
      }
      if (ch === ">") break;
      if (ch === "<" || ch === "\n" || ch === "\r") return null;
      cursor += 1;
    }
    if (cursor >= text.length || text.charAt(cursor) !== ">") return null;
    destEnd = cursor;
    cursor += 1;
  } else {
    let parens = 0;
    while (cursor < text.length) {
      const ch = text.charAt(cursor);
      if (ch === "\\" && cursor + 1 < text.length) {
        cursor += 2;
        continue;
      }
      if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") break;
      if (ch === "(") {
        parens += 1;
        cursor += 1;
        continue;
      }
      if (ch === ")") {
        if (parens === 0) break;
        parens -= 1;
        cursor += 1;
        continue;
      }
      cursor += 1;
    }
    destEnd = cursor;
  }

  const afterDest = cursor;
  while (
    cursor < text.length &&
    (text.charAt(cursor) === " " || text.charAt(cursor) === "\t")
  )
    cursor += 1;

  if (text.charAt(cursor) !== ")") {
    // An optional title must be separated from the destination by whitespace.
    if (cursor === afterDest) return null;
    const quote = text.charAt(cursor);
    if (quote === '"' || quote === "'") {
      cursor += 1;
      let closed = false;
      while (cursor < text.length) {
        const ch = text.charAt(cursor);
        if (ch === "\\" && cursor + 1 < text.length) {
          cursor += 2;
          continue;
        }
        if (ch === quote) {
          cursor += 1;
          closed = true;
          break;
        }
        cursor += 1;
      }
      if (!closed) return null;
    } else if (quote === "(") {
      cursor += 1;
      let parens = 1;
      let closed = false;
      while (cursor < text.length) {
        const ch = text.charAt(cursor);
        if (ch === "\\" && cursor + 1 < text.length) {
          cursor += 2;
          continue;
        }
        if (ch === "(") parens += 1;
        else if (ch === ")") {
          parens -= 1;
          if (parens === 0) {
            cursor += 1;
            closed = true;
            break;
          }
        }
        cursor += 1;
      }
      if (!closed) return null;
    } else {
      return null;
    }
    while (
      cursor < text.length &&
      (text.charAt(cursor) === " " || text.charAt(cursor) === "\t")
    )
      cursor += 1;
    if (text.charAt(cursor) !== ")") return null;
  }

  return { labelStart, labelEnd, destStart, destEnd, end: cursor + 1 };
}

type ParsedWiki = {
  rawTarget: string;
  label: string;
  page: string;
  anchor?: string;
  end: number;
};

/** Parse `[[Page]]`, `[[Page|Label]]`, `[[Page#Section|Label]]`. */
function parseWikiAt(text: string, start: number): ParsedWiki | null {
  if (text.charAt(start) !== "[" || text.charAt(start + 1) !== "[")
    return null;
  const close = text.indexOf("]]", start + 2);
  if (close === -1) return null;
  const inner = text.slice(start + 2, close);
  if (!inner || /[\r\n[\]]/.test(inner)) return null;
  const bar = inner.indexOf("|");
  const rawTarget = (bar === -1 ? inner : inner.slice(0, bar)).trim();
  if (!rawTarget) return null;
  const rawLabel = bar === -1 ? "" : inner.slice(bar + 1).trim();
  const label = rawLabel || rawTarget;
  const hash = rawTarget.indexOf("#");
  const page = (hash === -1 ? rawTarget : rawTarget.slice(0, hash)).trim();
  const anchorText = (hash === -1 ? "" : rawTarget.slice(hash + 1)).trim();
  const parsed: ParsedWiki = { rawTarget, label, page, end: close + 2 };
  if (anchorText) parsed.anchor = anchorText;
  return parsed;
}

type WikiResolver = (target: string) => string | undefined;

function resolveWikiTarget(
  wiki: ParsedWiki,
  filePath: string,
  resolver?: WikiResolver,
): string | null {
  if (wiki.page && isExternalScheme(wiki.page)) return null;
  if (!wiki.page) {
    if (!filePath) return null;
    return canonicalPath(filePath, "");
  }
  if (resolver) {
    // The resolver may key on the page name or on the full `Page#Section`
    // target; try the page first, then the raw target when they differ.
    const pageHit = resolver(wiki.page);
    if (typeof pageHit === "string" && pageHit.trim() !== "") return pageHit;
    if (wiki.rawTarget !== wiki.page) {
      const rawHit = resolver(wiki.rawTarget);
      if (typeof rawHit === "string" && rawHit.trim() !== "") return rawHit;
    }
  }
  const resolved = canonicalPath(wiki.page, dirnameOf(filePath));
  if (!resolved) return null;
  return extensionOf(resolved) ? resolved : `${resolved}.md`;
}

function escapeWikiLabel(label: string): string {
  // Keep generated Markdown labels parseable on a second pass.
  return label.replace(/\\/g, "\\\\").replace(/`/g, "\\`");
}

function rewriteDestination(raw: string, filePath: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("#")) return null;
  if (/^file:\/\//i.test(trimmed)) return null;
  const resolved = resolveDocTarget(trimmed, filePath);
  if (resolved.external || !resolved.path) return null;
  const href =
    fileUrlForPath(resolved.path) +
    (resolved.anchor ? `#${resolved.anchor}` : "");
  return href === raw ? null : href;
}

/** Index just past the closing fence line, or the end of the text. */
function consumeFenceBlock(
  text: string,
  openingLineEnd: number,
  open: { char: string; length: number },
): number {
  let pos = openingLineEnd;
  if (pos < text.length && text.charAt(pos) === "\n") pos += 1;
  while (pos < text.length) {
    const newline = text.indexOf("\n", pos);
    const lineEnd = newline === -1 ? text.length : newline;
    const raw = text.slice(pos, lineEnd);
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    const close = FENCE_CLOSE.exec(line);
    if (close) {
      const run = close[1] ?? "";
      if (run.charAt(0) === open.char && run.length >= open.length)
        return newline === -1 ? text.length : newline + 1;
    }
    if (newline === -1) return text.length;
    pos = newline + 1;
  }
  return text.length;
}

/**
 * Rewrite local Markdown links, images and reference definitions to `file://`
 * URLs so the preview can open them; convert wiki links to file:// Markdown
 * links too (custom schemes are treated as external by the desktop host).
 * Fenced code blocks and inline code spans are copied verbatim.
 */
export function rewriteMarkdownForPreview(
  text: string,
  filePath: string,
  options?: { wiki?: (target: string) => string | undefined },
): string {
  let current = rewriteMarkdownPass(text ?? "", filePath, options);
  // A stray bracket or escape next to a converted wiki link can make the
  // output parse as a new link on a second pass. Settle to a fixed point so
  // running the rewrite on its own output is a no-op.
  for (let pass = 0; pass < 8; pass += 1) {
    const next = rewriteMarkdownPass(current, filePath, options);
    if (next === current) break;
    current = next;
  }
  return current;
}

function rewriteMarkdownPass(
  text: string,
  filePath: string,
  options?: { wiki?: (target: string) => string | undefined },
): string {
  const source = text ?? "";
  let out = "";
  let i = 0;
  const length = source.length;

  while (i < length) {
    const atLineStart = i === 0 || source.charAt(i - 1) === "\n";
    if (atLineStart) {
      const newline = source.indexOf("\n", i);
      const lineEnd = newline === -1 ? length : newline;
      const rawLine = source.slice(i, lineEnd);
      const hasCr = rawLine.endsWith("\r");
      const line = hasCr ? rawLine.slice(0, -1) : rawLine;
      if (line.length > 0) {
        const fence = matchFenceOpen(line);
        if (fence) {
          const blockEnd = consumeFenceBlock(source, lineEnd, fence);
          out += source.slice(i, blockEnd);
          i = blockEnd;
          continue;
        }
        const ref = REF_DEFINITION.exec(line);
        if (ref && !(ref[2] ?? "").startsWith("^")) {
          const prefix = ref[1] ?? "";
          const dest = ref[3] ?? "";
          const suffix = ref[4] ?? "";
          const angle = dest.startsWith("<") && dest.endsWith(">");
          const inner = angle ? dest.slice(1, -1) : dest;
          const rewritten = rewriteDestination(inner, filePath);
          if (rewritten !== null) {
            out += `${prefix}${angle ? `<${rewritten}>` : rewritten}${suffix}${hasCr ? "\r" : ""}`;
          } else {
            out += rawLine;
          }
          i = lineEnd;
          continue;
        }
      }
    }

    const ch = source.charAt(i);
    if (ch === "\\" && i + 1 < length && isEscapable(source.charAt(i + 1))) {
      out += source.slice(i, i + 2);
      i += 2;
      continue;
    }
    if (ch === "`") {
      const next = skipCodeSpan(source, i);
      out += source.slice(i, next);
      i = next;
      continue;
    }
    if (ch === "!" && source.charAt(i + 1) === "[") {
      const link = parseInlineLinkAt(source, i + 1);
      if (link) {
        const rewritten = rewriteDestination(
          source.slice(link.destStart, link.destEnd),
          filePath,
        );
        // destStart/destEnd bracket only the destination text; for an
        // angle-bracket destination the `<` and `>` stay in the prefix/suffix.
        out += source.slice(i, link.destStart);
        if (rewritten === null) {
          out += source.slice(link.destStart, link.end);
        } else {
          out += rewritten + source.slice(link.destEnd, link.end);
        }
        i = link.end;
        continue;
      }
    }
    if (ch === "[") {
      if (source.charAt(i + 1) === "[") {
        const wiki = parseWikiAt(source, i);
        if (wiki) {
          const resolved = resolveWikiTarget(wiki, filePath, options?.wiki);
          if (resolved === null) {
            out += source.slice(i, wiki.end);
          } else {
            const label = escapeWikiLabel(wiki.label);
            // Use a real file URL, not a custom scheme: OpenCode Desktop routes
            // unknown schemes to the external/browser handler before LinkHandler
            // sees them, while file:// links stay inside the editor panel.
            const target = `${fileUrlForPath(resolved)}${wiki.anchor ? `#${wiki.anchor}` : ""}`;
            out += `[${label}](${target})`;
          }
          i = wiki.end;
          continue;
        }
      }
      const link = parseInlineLinkAt(source, i);
      if (link) {
        const rewritten = rewriteDestination(
          source.slice(link.destStart, link.destEnd),
          filePath,
        );
        out += source.slice(i, link.destStart);
        if (rewritten === null) {
          out += source.slice(link.destStart, link.end);
        } else {
          out += rewritten + source.slice(link.destEnd, link.end);
        }
        i = link.end;
        continue;
      }
    }

    out += ch;
    i += 1;
  }
  return out;
}

/** Local inline Markdown links/images and wiki links, in document order. */
export function extractMarkdownLinks(
  text: string,
  filePath: string,
): ExtractedLink[] {
  const source = text ?? "";
  const links: ExtractedLink[] = [];
  let i = 0;
  let line = 1;
  const length = source.length;

  const advanceTo = (next: number) => {
    for (let index = i; index < next; index += 1)
      if (source.charAt(index) === "\n") line += 1;
    i = next;
  };

  const recordMarkdown = (link: ParsedInlineLink) => {
    const label = source.slice(link.labelStart, link.labelEnd);
    const target = source.slice(link.destStart, link.destEnd).trim();
    if (!target) return;
    if (/^wiki:/i.test(target)) {
      const parsed = parseWikiHref(target);
      if (!parsed) return;
      const entry: ExtractedLink = {
        kind: "wiki",
        label,
        target,
        path: parsed.path,
        line,
      };
      if (parsed.anchor) entry.anchor = parsed.anchor;
      links.push(entry);
      return;
    }
    const resolved = resolveDocTarget(target, filePath);
    if (resolved.external || !resolved.path) return;
    const entry: ExtractedLink = {
      kind: "markdown",
      label,
      target,
      path: resolved.path,
      line,
    };
    if (resolved.anchor) entry.anchor = resolved.anchor;
    links.push(entry);
  };

  while (i < length) {
    const atLineStart = i === 0 || source.charAt(i - 1) === "\n";
    if (atLineStart) {
      const newline = source.indexOf("\n", i);
      const lineEnd = newline === -1 ? length : newline;
      const rawLine = source.slice(i, lineEnd);
      const lineText = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
      const fence = matchFenceOpen(lineText);
      if (fence) {
        const blockEnd = consumeFenceBlock(source, lineEnd, fence);
        advanceTo(blockEnd);
        continue;
      }
      if (REF_DEFINITION.test(lineText)) {
        // Reference definitions have no link label; skip the whole line so
        // link-looking text inside a title is not picked up either.
        advanceTo(lineEnd);
        continue;
      }
    }

    const ch = source.charAt(i);
    if (ch === "\\" && i + 1 < length && isEscapable(source.charAt(i + 1))) {
      advanceTo(i + 2);
      continue;
    }
    if (ch === "`") {
      advanceTo(skipCodeSpan(source, i));
      continue;
    }
    if (ch === "!" && source.charAt(i + 1) === "[") {
      const link = parseInlineLinkAt(source, i + 1);
      if (link) {
        recordMarkdown(link);
        advanceTo(link.end);
        continue;
      }
    }
    if (ch === "[") {
      if (source.charAt(i + 1) === "[") {
        const wiki = parseWikiAt(source, i);
        if (wiki) {
          const resolved = resolveWikiTarget(wiki, filePath);
          if (resolved !== null) {
            const entry: ExtractedLink = {
              kind: "wiki",
              label: wiki.label,
              target: wiki.rawTarget,
              path: resolved,
              line,
            };
            if (wiki.anchor) entry.anchor = wiki.anchor;
            links.push(entry);
          }
          advanceTo(wiki.end);
          continue;
        }
      }
      const link = parseInlineLinkAt(source, i);
      if (link) {
        recordMarkdown(link);
        advanceTo(link.end);
        continue;
      }
    }

    advanceTo(i + 1);
  }
  return links;
}
