// Standalone brand-styled HTML export and export-path helpers. Pure window
// code: no Node builtins and no external assets. Markdown -> HTML body and
// plain-text rendering live in ./export-render and are re-exported here so
// callers keep importing everything from "./export".

import { brandCss, contrastRatio, isCssColor, type BrandKit } from "./brand";
import {
  escapeHtml,
  markdownToHtml,
  normalizeHeadingText,
  safeOutline,
} from "./export-render";
import type { Heading } from "./markdown";

export { markdownToHtml, markdownToPlainText } from "./export-render";

const DEFAULT_FOOTER = "Exported from opencode-file-editor-plus";

// --- standalone document ---------------------------------------------------

function renderToc(outline: readonly Heading[]): string {
  const entries = outline.filter(
    (heading) => (heading.level === 2 || heading.level === 3) && heading.slug,
  );
  if (entries.length === 0) return "";
  const parts: string[] = [];
  let liOpen = false;
  let subOpen = false;
  for (const entry of entries) {
    const label = normalizeHeadingText(entry.text) || entry.slug;
    const link = `<a href="#${escapeHtml(entry.slug)}">${escapeHtml(label)}</a>`;
    if (entry.level === 2) {
      if (subOpen) {
        parts.push("</ul>");
        subOpen = false;
      }
      if (liOpen) {
        parts.push("</li>");
        liOpen = false;
      }
      parts.push(`<li>${link}`);
      liOpen = true;
      continue;
    }
    if (liOpen && !subOpen) {
      parts.push("<ul>");
      subOpen = true;
    }
    parts.push(`<li class="toc-sub">${link}</li>`);
  }
  if (subOpen) parts.push("</ul>");
  if (liOpen) parts.push("</li>");
  return [
    '<nav class="toc" aria-label="Table of contents">',
    "<ul>",
    ...parts,
    "</ul>",
    "</nav>",
  ].join("\n");
}

function slugifyColorKey(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "color";
}

/**
 * Picks the brand color with the strongest contrast against white as the
 * accent, returning a `var(--brand-color-<slug>, <value>)` expression whose
 * slug matches the declaration `brandCss` emits for the same kit.
 */
function brandAccent(brand: BrandKit | undefined): string {
  const fallback = "#1a5fb4";
  if (!brand || typeof brand.colors !== "object" || brand.colors === null) {
    return fallback;
  }
  const used = new Set<string>();
  let best: { slug: string; value: string; score: number } | null = null;
  for (const [rawName, rawValue] of Object.entries(brand.colors)) {
    if (typeof rawValue !== "string") continue;
    const value = rawValue.trim();
    if (!isCssColor(value)) continue;
    const base = slugifyColorKey(String(rawName));
    let slug = base;
    let suffix = 2;
    while (used.has(slug)) {
      slug = `${base}-${suffix}`;
      suffix += 1;
    }
    used.add(slug);
    const score = contrastRatio(value, "#ffffff") ?? 0;
    if (!best || score > best.score) best = { slug, value, score };
  }
  return best ? `var(--brand-color-${best.slug}, ${best.value})` : fallback;
}

function baseCss(accent: string): string {
  return `:root {
  color-scheme: light dark;
  --bg: #ffffff;
  --fg: #1c2128;
  --muted: #57606a;
  --border: #d0d7de;
  --code-bg: #f6f8fa;
  --accent: ${accent};
  --link: #0b5cad;
  --page: 46rem;
}
@media (prefers-color-scheme: dark) {
  :root { --bg: #0f1216; --fg: #e6e9ee; --muted: #9aa4b2; --border: #2c3440; --code-bg: #171c23; --link: #7cb7ff; }
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body { margin: 0; background: var(--bg); color: var(--fg); font-family: var(--brand-font-body, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif); font-size: 17px; line-height: 1.65; }
.page { max-width: var(--page); margin: 0 auto; padding: 2.25rem 1.25rem 3rem; }
.brand-header { border-bottom: 3px solid var(--accent); margin-bottom: 2rem; padding-bottom: 0.9rem; }
.brand-name { margin: 0; font-family: var(--brand-font-heading, Georgia, "Times New Roman", serif); font-size: 1.9rem; line-height: 1.15; color: var(--accent); letter-spacing: 0.01em; }
.brand-tagline { margin: 0.35rem 0 0; color: var(--muted); font-size: 1rem; }
h1, h2, h3, h4, h5, h6 { font-family: var(--brand-font-heading, Georgia, "Times New Roman", serif); line-height: 1.25; margin: 1.9em 0 0.6em; font-weight: 700; }
h1 { font-size: 2rem; padding-bottom: 0.3rem; border-bottom: 2px solid var(--accent); }
h2 { font-size: 1.5rem; padding-bottom: 0.25rem; border-bottom: 1px solid var(--border); }
h3 { font-size: 1.22rem; }
h4 { font-size: 1.05rem; }
h5, h6 { font-size: 0.95rem; color: var(--muted); }
p { margin: 0 0 1rem; }
a { color: var(--link); text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 2px; }
a:hover { text-decoration-thickness: 2px; }
del { color: var(--muted); }
hr { border: 0; border-top: 1px solid var(--border); margin: 2rem 0; }
blockquote { margin: 1.25rem 0; padding: 0.35rem 1rem; border-left: 4px solid var(--accent); color: var(--muted); }
blockquote > :last-child { margin-bottom: 0; }
ul, ol { margin: 0 0 1rem; padding-left: 1.6rem; }
li { margin: 0.25rem 0; }
li > ul, li > ol { margin: 0.25rem 0; }
code, pre, kbd, samp { font-family: var(--brand-font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace); }
code { font-size: 0.9em; }
:not(pre) > code { background: var(--code-bg); border: 1px solid var(--border); border-radius: 4px; padding: 0.1em 0.35em; }
pre { background: var(--code-bg); border: 1px solid var(--border); border-radius: 8px; padding: 0.9rem 1rem; overflow-x: auto; line-height: 1.5; font-size: 0.9rem; }
pre code { background: none; border: 0; padding: 0; font-size: inherit; }
table { width: 100%; border-collapse: collapse; margin: 1.25rem 0; font-size: 0.95rem; }
th, td { border: 1px solid var(--border); padding: 0.45rem 0.65rem; text-align: left; vertical-align: top; }
th { background: var(--code-bg); font-family: var(--brand-font-heading, Georgia, "Times New Roman", serif); }
img { max-width: 100%; height: auto; border-radius: 4px; }
.wiki-link { border-bottom: 1px dashed var(--muted); }
.toc { border: 1px solid var(--border); border-radius: 8px; background: var(--code-bg); padding: 0.75rem 1.1rem; margin: 0 0 2rem; font-size: 0.95rem; }
.toc ul { margin: 0.25rem 0; padding-left: 1.2rem; }
.toc > ul { padding-left: 0; list-style: none; }
.toc li { margin: 0.15rem 0; }
.toc .toc-sub { font-size: 0.9em; }
footer { margin-top: 2.5rem; padding-top: 0.9rem; border-top: 1px solid var(--border); color: var(--muted); font-size: 0.85rem; }
@media print {
  :root { --bg: #ffffff; --fg: #000000; --muted: #333333; --border: #999999; --code-bg: #f3f3f3; --link: #000000; }
  body { font-size: 11pt; background: #ffffff; color: #000000; }
  .page { max-width: none; padding: 0; }
  pre { white-space: pre-wrap; overflow-wrap: anywhere; }
  a { color: inherit; text-decoration: underline; }
  .toc { break-inside: avoid; }
  h1, h2, h3 { break-after: avoid; }
}`;
}

/**
 * Full `<!doctype html>` document with embedded CSS, optional brand tokens and
 * header, optional table of contents, and a footer. No external assets.
 */
export function renderStandaloneHtml(
  markdown: string,
  options: {
    title: string;
    brand?: BrandKit;
    sourcePath?: string;
    toc?: boolean;
    footer?: string;
  },
): string {
  const source = typeof markdown === "string" ? markdown : String(markdown ?? "");
  const requestedTitle = typeof options?.title === "string" ? options.title : "";
  const rendered = markdownToHtml(source, {
    sourcePath: options?.sourcePath,
    title: requestedTitle,
  });
  const brand = options?.brand;
  const brandStyle = brand ? brandCss(brand) : "";
  const css = brandStyle ? `${brandStyle}${baseCss(brandAccent(brand))}` : baseCss(brandAccent(brand));

  let header = "";
  if (brand) {
    const brandName =
      typeof brand.name === "string" && brand.name.trim()
        ? brand.name.trim()
        : "Untitled brand";
    const tagline = typeof brand.tagline === "string" ? brand.tagline.trim() : "";
    header = `<header class="brand-header">\n<p class="brand-name">${escapeHtml(brandName)}</p>\n`;
    if (tagline) header += `<p class="brand-tagline">${escapeHtml(tagline)}</p>\n`;
    header += "</header>\n";
  }
  const toc = options?.toc ? renderToc(safeOutline(source)) : "";
  const tocBlock = toc ? `${toc}\n` : "";
  const bodyBlock = rendered.body ? `${rendered.body}\n` : "";
  const footerText =
    typeof options?.footer === "string" && options.footer.trim().length > 0
      ? options.footer.trim()
      : DEFAULT_FOOTER;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(rendered.title)}</title>
<style>
${css}</style>
</head>
<body>
<div class="page">
${header}${tocBlock}${bodyBlock}<footer>${escapeHtml(footerText)}</footer>
</div>
</body>
</html>
`;
}

// --- export path -----------------------------------------------------------

/**
 * Suggests the sibling export path for `filePath` with a new extension.
 * Keeps the directory and its slash style; a path already ending in that
 * extension (case-insensitive) is returned unchanged.
 */
export function suggestExportPath(filePath: string, extension: string): string {
  const path = typeof filePath === "string" ? filePath : String(filePath ?? "");
  if (!path) return path;
  const ext = (typeof extension === "string" ? extension : "")
    .trim()
    .replace(/^\.+/, "");
  if (!ext) return path;
  const slash = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  const directory = path.slice(0, slash + 1);
  const base = path.slice(slash + 1);
  if (!base) return path;
  if (base.toLowerCase().endsWith(`.${ext.toLowerCase()}`)) return path;
  const dot = base.lastIndexOf(".");
  const stem = dot > 0 ? base.slice(0, dot) : base;
  return `${directory}${stem}.${ext}`;
}
