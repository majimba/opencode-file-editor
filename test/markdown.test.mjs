import assert from "node:assert/strict";
import test from "node:test";
import {
  extractMarkdownLinks,
  fileUrlForPath,
  outlineMarkdown,
  parseWikiHref,
  resolveDocTarget,
  rewriteMarkdownForPreview,
  slugifyHeading,
  wikiHref,
} from "./.build/markdown.mjs";

// Same decoding rule as hrefPath in links.ts, kept local so this test only
// depends on the markdown build.
function decodeFileHref(href) {
  assert.ok(href.startsWith("file://"), `not a file URL: ${href}`);
  let path = decodeURIComponent(href.slice("file://".length));
  if (/^\/[A-Za-z]:[\\/]/.test(path)) path = path.slice(1);
  return path;
}

const guide = "/Users/tim/My Project/.opencode/guide.md";
const winGuide = "C:/Users/tim/My Rep/docs/guide.md";

test("slugifyHeading folds to GitHub-style lowercase ASCII slugs", () => {
  assert.equal(slugifyHeading("Hello, World!"), "hello-world");
  assert.equal(slugifyHeading("  Multiple   Spaces  "), "multiple-spaces");
  assert.equal(slugifyHeading("Café au lait"), "cafe-au-lait");
  assert.equal(slugifyHeading("C++ & C# Guide"), "c-c-guide");
  assert.equal(slugifyHeading("---leading and trailing---"), "leading-and-trailing");
  assert.equal(slugifyHeading("Section 2.1"), "section-21");
  assert.equal(slugifyHeading("snake_case"), "snakecase");
  assert.equal(slugifyHeading("!!!"), "");
  assert.equal(slugifyHeading(""), "");
});

test("outlineMarkdown reads ATX headings with levels, lines and slugs", () => {
  const text = [
    "# Title",
    "",
    "## Section One",
    "### Deep",
    "#not-a-heading",
    "####### too many hashes",
    "## Closed ##",
    "   ### Indented three",
  ].join("\n");
  assert.deepEqual(outlineMarkdown(text), [
    { level: 1, text: "Title", line: 1, slug: "title" },
    { level: 2, text: "Section One", line: 3, slug: "section-one" },
    { level: 3, text: "Deep", line: 4, slug: "deep" },
    { level: 2, text: "Closed", line: 7, slug: "closed" },
    { level: 3, text: "Indented three", line: 8, slug: "indented-three" },
  ]);
});

test("outlineMarkdown skips YAML frontmatter but keeps real line numbers", () => {
  const text = [
    "---",
    "title: Hidden",
    "# not a heading",
    "---",
    "# Real Heading",
    "## Next",
  ].join("\n");
  assert.deepEqual(outlineMarkdown(text), [
    { level: 1, text: "Real Heading", line: 5, slug: "real-heading" },
    { level: 2, text: "Next", line: 6, slug: "next" },
  ]);
});

test("outlineMarkdown ignores headings inside backtick and tilde fences", () => {
  const text = [
    "# Before",
    "```md",
    "# Inside backticks",
    "```",
    "~~~bash",
    "# Inside tildes",
    "~~~",
    "# After",
  ].join("\n");
  assert.deepEqual(outlineMarkdown(text), [
    { level: 1, text: "Before", line: 1, slug: "before" },
    { level: 1, text: "After", line: 8, slug: "after" },
  ]);
});

test("outlineMarkdown strips inline formatting for display and slugs", () => {
  const text =
    "# **Bold** _italic_ `code` [Link](https://x.test) ![Alt](img.png) ~~old~~ snake_case";
  const [heading] = outlineMarkdown(text);
  assert.equal(
    heading.text,
    "Bold italic code Link Alt old snake_case",
  );
  assert.equal(heading.slug, "bold-italic-code-link-alt-old-snakecase");
});

test("outlineMarkdown makes duplicate and empty slugs unique", () => {
  const text = ["# Foo", "## Foo", "# Foo", "# !!!", "# ???"].join("\n");
  assert.deepEqual(
    outlineMarkdown(text).map((heading) => heading.slug),
    ["foo", "foo-1", "foo-2", "section", "section-1"],
  );
});

test("outlineMarkdown handles CRLF and empty input", () => {
  const text = "---\r\nx: 1\r\n---\r\n# One\r\n## Two\r\n";
  assert.deepEqual(outlineMarkdown(text), [
    { level: 1, text: "One", line: 4, slug: "one" },
    { level: 2, text: "Two", line: 5, slug: "two" },
  ]);
  assert.deepEqual(outlineMarkdown(""), []);
});

test("fileUrlForPath encodes %, spaces, #, ? and keeps hrefPath decoding", () => {
  assert.equal(
    fileUrlForPath("/Users/a b/c#1.md"),
    "file:///Users/a%20b/c%231.md",
  );
  assert.equal(fileUrlForPath("C:/x y/z.md"), "file:///C:/x%20y/z.md");
  assert.equal(fileUrlForPath("C:\\x y\\z.md"), "file:///C:/x%20y/z.md");
  assert.equal(
    fileUrlForPath("/tmp/100% done?.md"),
    "file:///tmp/100%25%20done%3F.md",
  );
  assert.equal(fileUrlForPath("/Users/a (1).md"), "file:///Users/a%20%281%29.md");
  assert.equal(fileUrlForPath("~/notes.md"), "file://~/notes.md");

  for (const original of [
    "/Users/a b/c#1.md",
    "C:/x y/z.md",
    "/tmp/100% done?.md",
    "/Users/a (1).md",
  ]) {
    assert.equal(decodeFileHref(fileUrlForPath(original)), original);
  }
});

test("wikiHref and parseWikiHref round-trip paths and anchors", () => {
  const href = wikiHref("/Users/me/docs/My Page#1.md", "Section 2");
  assert.equal(
    href,
    "wiki:%2FUsers%2Fme%2Fdocs%2FMy%20Page%231.md#Section 2",
  );
  assert.deepEqual(parseWikiHref(href), {
    path: "/Users/me/docs/My Page#1.md",
    anchor: "Section 2",
  });
  assert.deepEqual(parseWikiHref(wikiHref("/a/b.md")), { path: "/a/b.md" });
  assert.deepEqual(parseWikiHref(wikiHref("/a/b.md", "")), { path: "/a/b.md" });
  assert.deepEqual(parseWikiHref("wiki:%2Fa.md#A#B"), {
    path: "/a.md",
    anchor: "A#B",
  });
  assert.equal(parseWikiHref("https://example.com"), null);
  assert.equal(parseWikiHref(""), null);
  assert.deepEqual(parseWikiHref("wiki:%ZZ"), { path: "%ZZ" });
});

test("resolveDocTarget resolves POSIX relative, absolute and percent-escaped targets", () => {
  assert.deepEqual(
    resolveDocTarget("../docs/My%20Doc.md#part", guide),
    { path: "/Users/tim/My Project/docs/My Doc.md", anchor: "part", external: false },
  );
  assert.deepEqual(resolveDocTarget("<a b.md>", guide), {
    path: "/Users/tim/My Project/.opencode/a b.md",
    external: false,
  });
  assert.deepEqual(resolveDocTarget("/etc/hosts", guide), {
    path: "/etc/hosts",
    external: false,
  });
  assert.deepEqual(resolveDocTarget("~/notes.md", guide), {
    path: "~/notes.md",
    external: false,
  });
  assert.deepEqual(resolveDocTarget("#only", guide), {
    path: "",
    anchor: "only",
    external: false,
  });
  assert.deepEqual(resolveDocTarget("", guide), { path: "", external: false });
});

test("resolveDocTarget resolves Windows relative and drive paths", () => {
  assert.deepEqual(resolveDocTarget("../img/a.png", winGuide), {
    path: "C:/Users/tim/My Rep/img/a.png",
    external: false,
  });
  assert.deepEqual(resolveDocTarget("..\\img\\a.png", winGuide), {
    path: "C:/Users/tim/My Rep/img/a.png",
    external: false,
  });
  assert.deepEqual(resolveDocTarget("C:/data/a.md", winGuide), {
    path: "C:/data/a.md",
    external: false,
  });
});

test("resolveDocTarget leaves schemes external except file://", () => {
  for (const target of [
    "https://example.com/a#b",
    "http://example.com",
    "mailto:a@b.co",
    "tel:+260123",
    "data:text/plain,hi",
  ]) {
    const resolved = resolveDocTarget(target, guide);
    assert.equal(resolved.external, true, target);
  }
  assert.deepEqual(resolveDocTarget("https://example.com/a#b", guide), {
    path: "https://example.com/a",
    anchor: "b",
    external: true,
  });
  assert.deepEqual(
    resolveDocTarget("file:///Users/a%20b/c%231.md#part", guide),
    { path: "/Users/a b/c#1.md", anchor: "part", external: false },
  );
  assert.deepEqual(
    resolveDocTarget("file:///C:/My%20Docs/a.md", winGuide),
    { path: "C:/My Docs/a.md", external: false },
  );
});

test("rewriteMarkdownForPreview rewrites relative links, images and anchors", () => {
  const text = [
    "[Docs](../docs/My%20Doc.md#Part \"Title\")",
    "![Chart](img/chart.png)",
    "[Abs](/etc/hosts)",
    "[Win](C:/data/a.md)",
    "[Parens](file(1).md)",
  ].join("\n\n");
  const out = rewriteMarkdownForPreview(text, guide);
  assert.ok(
    out.includes(
      "[Docs](file:///Users/tim/My%20Project/docs/My%20Doc.md#Part \"Title\")",
    ),
  );
  assert.ok(
    out.includes(
      "![Chart](file:///Users/tim/My%20Project/.opencode/img/chart.png)",
    ),
  );
  assert.ok(out.includes("[Abs](file:///etc/hosts)"));
  assert.ok(out.includes("[Win](file:///C:/data/a.md)"));
  assert.ok(
    out.includes(
      "[Parens](file:///Users/tim/My%20Project/.opencode/file%281%29.md)",
    ),
  );
  assert.equal(rewriteMarkdownForPreview(out, guide), out);
});

test("rewriteMarkdownForPreview encodes %, # and ? in destinations", () => {
  const text = "[a](100%25.md) [b](c%231.md#anchor) [c](what%3F.md)";
  const out = rewriteMarkdownForPreview(text, guide);
  assert.ok(
    out.includes("[a](file:///Users/tim/My%20Project/.opencode/100%25.md)"),
  );
  assert.ok(
    out.includes(
      "[b](file:///Users/tim/My%20Project/.opencode/c%231.md#anchor)",
    ),
  );
  assert.ok(
    out.includes("[c](file:///Users/tim/My%20Project/.opencode/what%3F.md)"),
  );
});

test("rewriteMarkdownForPreview rewrites Windows-relative links", () => {
  const out = rewriteMarkdownForPreview(
    "[Other](other.md#top) [Drive](<D:/x y/z.md> \"t\")",
    winGuide,
  );
  assert.equal(
    out,
    "[Other](file:///C:/Users/tim/My%20Rep/docs/other.md#top) [Drive](<file:///D:/x%20y/z.md> \"t\")",
  );
});

test("rewriteMarkdownForPreview preserves angle-bracket destinations and titles", () => {
  const out = rewriteMarkdownForPreview(
    "[My File](<my file.md> \"A title\") and ![Pic](<img/a b.png> 'T')",
    guide,
  );
  assert.equal(
    out,
    "[My File](<file:///Users/tim/My%20Project/.opencode/my%20file.md> \"A title\") and ![Pic](<file:///Users/tim/My%20Project/.opencode/img/a%20b.png> 'T')",
  );
});

test("rewriteMarkdownForPreview leaves external, anchor and file links alone", () => {
  const text = [
    "[web](https://example.com) ",
    "[mail](mailto:a@b.co) ",
    "[tel](tel:+260123) ",
    "[data](data:text/plain,hi) ",
    "[jump](#local) ",
    "[already](file:///Users/tim/My%20Project/.opencode/a.md#x) ",
    "[]() [angle](<>)",
  ].join("");
  assert.equal(rewriteMarkdownForPreview(text, guide), text);
});

test("rewriteMarkdownForPreview rewrites reference definitions and keeps titles", () => {
  const text = [
    "[ref]: ../docs/a.md \"Title\"",
    "[angle]: <my file.md> 'Single'",
    "[paren]: sub/b.md (Paren title)",
    "[web]: https://example.com",
    "[^1]: ../footnote-text.md",
  ].join("\n");
  const out = rewriteMarkdownForPreview(text, guide);
  assert.equal(
    out,
    [
      "[ref]: file:///Users/tim/My%20Project/docs/a.md \"Title\"",
      "[angle]: <file:///Users/tim/My%20Project/.opencode/my%20file.md> 'Single'",
      "[paren]: file:///Users/tim/My%20Project/.opencode/sub/b.md (Paren title)",
      "[web]: https://example.com",
      "[^1]: ../footnote-text.md",
    ].join("\n"),
  );
});

test("rewriteMarkdownForPreview leaves fenced code and inline code untouched", () => {
  const text = [
    "Before [a](a.md)",
    "```md",
    "[inside](inside.md)",
    "[[InsideWiki]]",
    "```",
    "~~~",
    "![also](inside.png)",
    "~~~",
    "Inline `[no](no.md)` and ``[[NoWiki]]`` stay, but [yes](yes.md) changes.",
  ].join("\n");
  const out = rewriteMarkdownForPreview(text, guide);
  assert.ok(out.includes("```md\n[inside](inside.md)\n[[InsideWiki]]\n```"));
  assert.ok(out.includes("~~~\n![also](inside.png)\n~~~"));
  assert.ok(out.includes("Inline `[no](no.md)` and ``[[NoWiki]]`` stay"));
  assert.ok(
    out.includes(
      "[a](file:///Users/tim/My%20Project/.opencode/a.md)",
    ),
  );
  assert.ok(
    out.includes(
      "[yes](file:///Users/tim/My%20Project/.opencode/yes.md)",
    ),
  );
  assert.ok(!out.includes("InsideWiki]("));
});

test("rewriteMarkdownForPreview converts wiki links with labels and anchors", () => {
  const out = rewriteMarkdownForPreview(
    [
      "[[Page]]",
      "[[Page|Label]]",
      "[[Page#Section|Label Two]]",
      "[[Sub/Other]]",
      "[[guide.md]]",
      "[[../docs/Parent]]",
      "[[#Here|This section]]",
      "[[Page#Only Anchor]]",
      "[[https://example.com]]",
    ].join("\n"),
    guide,
  );
  const page = "file:///Users/tim/My%20Project/.opencode/Page.md";
  assert.equal(
    out,
    [
      `[Page](${page})`,
      `[Label](${page})`,
      `[Label Two](${page}#Section)`,
      `[Sub/Other](${page.replace("Page.md", "Sub/Other.md")})`,
      `[guide.md](${page.replace("Page.md", "guide.md")})`,
      "[../docs/Parent](file:///Users/tim/My%20Project/docs/Parent.md)",
      `[This section](${page.replace("Page.md", "guide.md")}#Here)`,
      `[Page#Only Anchor](${page}#Only Anchor)`,
      "[[https://example.com]]",
    ].join("\n"),
  );
  assert.equal(rewriteMarkdownForPreview(out, guide), out);
});

test("rewriteMarkdownForPreview lets options.wiki override the resolved path", () => {
  const seen = [];
  const out = rewriteMarkdownForPreview(
    "[[Page]] and [[Page#Sec|Linked]]",
    guide,
    {
      wiki: (target) => {
        seen.push(target);
        return target === "Page" ? "/custom/Page.md" : undefined;
      },
    },
  );
  assert.equal(
    out,
    "[Page](file:///custom/Page.md) and [Linked](file:///custom/Page.md#Sec)",
  );
  assert.ok(seen.includes("Page"));

  // A resolver keyed on the raw target with the anchor still works.
  const raw = rewriteMarkdownForPreview("[[Page#Sec|Linked]]", guide, {
    wiki: (target) =>
      target === "Page#Sec" ? "/custom/Page.md" : undefined,
  });
  assert.equal(raw, "[Linked](file:///custom/Page.md#Sec)");
});

test("rewriteMarkdownForPreview handles nested brackets, code in labels and escapes", () => {
  const text =
    "[a `b`](rel.md) \\[escaped](no.md) \\[[NoWiki]] [x](a(1).md \"t\")";
  const out = rewriteMarkdownForPreview(text, guide);
  assert.ok(
    out.includes(
      "[a `b`](file:///Users/tim/My%20Project/.opencode/rel.md)",
    ),
  );
  assert.ok(out.includes("\\[escaped](no.md) \\[[NoWiki]]"));
  assert.ok(
    out.includes(
      "[x](file:///Users/tim/My%20Project/.opencode/a%281%29.md \"t\")",
    ),
  );
});

test("extractMarkdownLinks returns local markdown and wiki links with lines", () => {
  const text = [
    "# Guide",
    "",
    "See [Setup](../README.md#setup), [ext](https://example.com) and [jump](#local).",
    '![Diagram](img/diagram.png "Pic")',
    "",
    "Wiki [[Page One]] and [[Sub/Page#Part|Labeled]].",
    "`[hidden](hidden.md)` and ``[[Hidden]]``.",
    '[ref]: ./other.md "Title"',
    "```md",
    "[fenced](fenced.md)",
    "[[FencedWiki]]",
    "```",
    "[After](../../outside.md)",
  ].join("\n");
  const links = extractMarkdownLinks(text, "/Users/me/proj/docs/guide.md");
  assert.deepEqual(links, [
    {
      kind: "markdown",
      label: "Setup",
      target: "../README.md#setup",
      path: "/Users/me/proj/README.md",
      anchor: "setup",
      line: 3,
    },
    {
      kind: "markdown",
      label: "Diagram",
      target: "img/diagram.png",
      path: "/Users/me/proj/docs/img/diagram.png",
      line: 4,
    },
    {
      kind: "wiki",
      label: "Page One",
      target: "Page One",
      path: "/Users/me/proj/docs/Page One.md",
      line: 6,
    },
    {
      kind: "wiki",
      label: "Labeled",
      target: "Sub/Page#Part",
      path: "/Users/me/proj/docs/Sub/Page.md",
      anchor: "Part",
      line: 6,
    },
    {
      kind: "markdown",
      label: "After",
      target: "../../outside.md",
      path: "/Users/me/outside.md",
      line: 13,
    },
  ]);
});

test("extractMarkdownLinks handles angle destinations, file URLs and rewritten wiki links", () => {
  const text = [
    "[Spaced](<my file.md#Part>)",
    "[File](file:///Users/a%20b/c.md#top)",
    "[W](wiki:%2Fabs%2FP.md#Sec)",
    "[Win](C:/docs/a.md)",
    "[Ext](mailto:a@b.co) [Only](#x) []()",
  ].join("\n");
  assert.deepEqual(extractMarkdownLinks(text, "/work/docs/guide.md"), [
    {
      kind: "markdown",
      label: "Spaced",
      target: "my file.md#Part",
      path: "/work/docs/my file.md",
      anchor: "Part",
      line: 1,
    },
    {
      kind: "markdown",
      label: "File",
      target: "file:///Users/a%20b/c.md#top",
      path: "/Users/a b/c.md",
      anchor: "top",
      line: 2,
    },
    {
      kind: "wiki",
      label: "W",
      target: "wiki:%2Fabs%2FP.md#Sec",
      path: "/abs/P.md",
      anchor: "Sec",
      line: 3,
    },
    {
      kind: "markdown",
      label: "Win",
      target: "C:/docs/a.md",
      path: "C:/docs/a.md",
      line: 4,
    },
  ]);
  assert.deepEqual(extractMarkdownLinks("", "/work/a.md"), []);
});

test("extractMarkdownLinks counts CRLF lines and ignores escaped links", () => {
  const text = "line\r\n\\[no](no.md)\r\n[yes](yes.md)\r\n";
  assert.deepEqual(extractMarkdownLinks(text, "/w/a.md"), [
    {
      kind: "markdown",
      label: "yes",
      target: "yes.md",
      path: "/w/yes.md",
      line: 3,
    },
  ]);
});
