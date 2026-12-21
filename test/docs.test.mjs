import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDocsIndex,
  docNeighbors,
  docTitle,
  filterDocs,
  inferDocTitle,
  isDocPath,
  relativeDocLink,
  renderAgentBrief,
  sortDocPaths,
} from "./.build/docs.mjs";

test("isDocPath accepts Markdown-family extensions case-insensitively", () => {
  for (const path of [
    "README.md",
    "docs/guide.markdown",
    "notes/a.mdown",
    "page.MDX",
    "UPPER.MD",
  ])
    assert.equal(isDocPath(path), true, path);
  for (const path of ["", "a.txt", "md", "a.md.txt", "Makefile", "docs/"])
    assert.equal(isDocPath(path), false, path);
});

test("docTitle prefers the first real H1 and otherwise falls back", () => {
  const text = [
    "---",
    "title: frontmatter",
    "# Not this one",
    "---",
    "# **Real** Title",
    "## Subheading",
  ].join("\n");
  assert.equal(docTitle(text, "fallback"), "Real Title");
  assert.equal(docTitle("## Only H2\n", "docs/guide.md"), "docs/guide.md");
  assert.equal(docTitle("```\n# Inside fence\n```\n", "fallback"), "fallback");
  assert.equal(docTitle("", "fallback"), "fallback");
});

test("inferDocTitle keeps human names for README, index and regular docs", () => {
  assert.equal(inferDocTitle("README.md"), "README");
  assert.equal(inferDocTitle("docs/index.md"), "docs");
  assert.equal(inferDocTitle("docs/guide.md"), "guide");
  assert.equal(inferDocTitle("guide.markdown"), "guide");
  assert.equal(inferDocTitle("docs\\setup.md"), "setup");
  assert.equal(inferDocTitle("notes/my.notes.md"), "my.notes");
  assert.equal(inferDocTitle("docs/README.md"), "docs");
  assert.equal(inferDocTitle("index.md"), "Index");
  assert.equal(inferDocTitle(""), "Untitled");
});

test("sortDocPaths orders by depth, README first, then locale compare", () => {
  const input = [
    "docs/guide.md",
    "README.md",
    "docs/api.md",
    "AGENTS.md",
    "docs/README.md",
  ];
  const expected = [
    "README.md",
    "AGENTS.md",
    "docs/README.md",
    "docs/api.md",
    "docs/guide.md",
  ];
  assert.deepEqual(sortDocPaths(input), expected);
  assert.deepEqual(sortDocPaths([...input].reverse()), expected);
  assert.equal(input[0], "docs/guide.md");
  assert.deepEqual(sortDocPaths([]), []);
});

test("sortDocPaths compares numeric chunks like a human list", () => {
  assert.deepEqual(sortDocPaths(["docs/ch10.md", "docs/ch2.md"]), [
    "docs/ch2.md",
    "docs/ch10.md",
  ]);
});

test("sortDocPaths normalizes separators for comparison but keeps originals", () => {
  assert.deepEqual(sortDocPaths(["docs\\b.md", "a.md", "docs\\a.md"]), [
    "a.md",
    "docs\\a.md",
    "docs\\b.md",
  ]);
});

test("filterDocs matches every token in path or title, case-insensitively", () => {
  const docs = [
    { path: "README.md", title: "Project README" },
    { path: "docs/setup.md", title: "Setup guide" },
    { path: "docs/api.md", title: "API reference" },
    { path: "notes/scratch.md" },
  ];
  assert.deepEqual(filterDocs(docs, "readme"), [docs[0]]);
  assert.deepEqual(filterDocs(docs, "SETUP Guide"), [docs[1]]);
  assert.deepEqual(filterDocs(docs, "docs guide"), [docs[1]]);
  assert.deepEqual(filterDocs(docs, "api"), [docs[2]]);
  assert.deepEqual(filterDocs(docs, "scratch"), [docs[3]]);
  assert.deepEqual(filterDocs(docs, "missing"), []);
  assert.deepEqual(filterDocs(docs, "docs "), [docs[1], docs[2]]);
  assert.deepEqual(filterDocs(docs, ""), docs);
  assert.deepEqual(filterDocs(docs, "   "), docs);
  assert.notEqual(filterDocs(docs, ""), docs);
});

test("docNeighbors walks sorted order without wrapping", () => {
  const paths = ["docs/c.md", "docs/a.md", "README.md", "docs/b.md"];
  // Sorted: README.md (depth 1), docs/a.md, docs/b.md, docs/c.md.
  assert.deepEqual(docNeighbors(paths, "README.md"), { next: "docs/a.md" });
  assert.deepEqual(docNeighbors(paths, "docs/a.md"), {
    previous: "README.md",
    next: "docs/b.md",
  });
  assert.deepEqual(docNeighbors(paths, "docs/c.md"), {
    previous: "docs/b.md",
  });
  assert.deepEqual(docNeighbors(["README.md"], "README.md"), {});
  assert.deepEqual(docNeighbors(paths, "docs/missing.md"), {});
  assert.deepEqual(docNeighbors([], "README.md"), {});
});

test("relativeDocLink builds POSIX relative links from any directory", () => {
  assert.equal(relativeDocLink(".opencode", "docs/a.md"), "../docs/a.md");
  assert.equal(relativeDocLink("docs", "docs/a.md"), "a.md");
  assert.equal(relativeDocLink("docs/guides", "docs/api/a.md"), "../api/a.md");
  assert.equal(relativeDocLink("", "docs/a.md"), "docs/a.md");
  assert.equal(relativeDocLink("a/b", "a/b"), ".");
  assert.equal(relativeDocLink(".opencode/", "docs/a.md"), "../docs/a.md");
  assert.equal(
    relativeDocLink("/Users/me/proj/.opencode", "/Users/me/proj/docs/a.md"),
    "../docs/a.md",
  );
  assert.equal(relativeDocLink("/", "/a.md"), "a.md");
  assert.equal(relativeDocLink("docs", "docs\\a.md"), "a.md");
});

const sampleEntries = [
  {
    path: "docs/guide.md",
    title: "Guide",
    headings: [
      { level: 1, text: "Guide", line: 1, slug: "guide" },
      { level: 2, text: "Install", line: 3, slug: "install" },
      { level: 3, text: "Windows", line: 5, slug: "windows" },
      { level: 4, text: "Too deep", line: 7, slug: "too-deep" },
    ],
  },
  {
    path: "README.md",
    title: "README",
    headings: [
      { level: 1, text: "README", line: 1, slug: "readme" },
      { level: 2, text: "Overview", line: 3, slug: "overview" },
    ],
  },
];

test("buildDocsIndex renders title, warning, count, doc links and heading bullets", () => {
  const markdown = buildDocsIndex(sampleEntries);
  assert.ok(markdown.startsWith("# Docs index\n"));
  assert.ok(
    markdown.includes(
      "Generated by opencode-file-editor-plus. Re-run after docs change.",
    ),
  );
  assert.ok(markdown.includes("2 docs"));
  assert.ok(markdown.includes("- [README](../README.md)"));
  assert.ok(markdown.includes("- [Guide](../docs/guide.md)"));
  assert.ok(
    markdown.indexOf("- [README](../README.md)") <
      markdown.indexOf("- [Guide](../docs/guide.md)"),
  );
  assert.ok(markdown.includes("  - [Overview](../README.md#overview)"));
  assert.ok(markdown.includes("  - [Install](../docs/guide.md#install)"));
  assert.ok(markdown.includes("  - [Windows](../docs/guide.md#windows)"));
  assert.ok(!markdown.includes("Too deep"));
  assert.ok(!markdown.includes("  - [Guide](../docs/guide.md#guide)"));
  assert.ok(markdown.endsWith("\n"));
  assert.equal(buildDocsIndex([...sampleEntries].reverse()), markdown);
});

test("buildDocsIndex supports a custom title and index directory", () => {
  const markdown = buildDocsIndex(sampleEntries, {
    title: "Workspace docs",
    indexDirectory: "docs",
  });
  assert.ok(markdown.startsWith("# Workspace docs\n"));
  assert.ok(markdown.includes("- [Guide](guide.md)"));
  assert.ok(markdown.includes("- [README](../README.md)"));
  assert.ok(markdown.includes("  - [Install](guide.md#install)"));

  const atRoot = buildDocsIndex(sampleEntries, { indexDirectory: "" });
  assert.ok(atRoot.includes("- [Guide](docs/guide.md)"));
  assert.ok(atRoot.includes("- [README](README.md)"));
});

test("buildDocsIndex keeps an H1 that differs from the title", () => {
  const markdown = buildDocsIndex([
    {
      path: "docs/a.md",
      title: "Doc A",
      headings: [
        { level: 1, text: "Doc A", line: 1, slug: "doc-a" },
        { level: 1, text: "Appendix", line: 5, slug: "appendix" },
      ],
    },
  ]);
  assert.ok(!markdown.includes("[Doc A](docs/a.md#doc-a)"));
  assert.ok(markdown.includes("  - [Appendix](../docs/a.md#appendix)"));
});

test("buildDocsIndex caps heading bullets at 20 per doc", () => {
  const headings = Array.from({ length: 25 }, (_, index) => ({
    level: 2,
    text: `Section ${index + 1}`,
    line: index + 1,
    slug: `section-${index + 1}`,
  }));
  const markdown = buildDocsIndex([
    { path: "docs/long.md", title: "Long", headings },
  ]);
  const bullets = markdown
    .split("\n")
    .filter((line) => line.startsWith("  - ["));
  assert.equal(bullets.length, 20);
  assert.ok(markdown.includes("  - [Section 1](../docs/long.md#section-1)"));
  assert.ok(markdown.includes("  - [Section 20](../docs/long.md#section-20)"));
  assert.ok(!markdown.includes("Section 21"));
});

test("buildDocsIndex handles empty entries, missing paths and fallback titles", () => {
  const empty = buildDocsIndex([]);
  assert.ok(empty.startsWith("# Docs index\n"));
  assert.ok(empty.includes("0 docs"));
  assert.ok(empty.includes("No Markdown documents found"));
  assert.ok(
    empty.includes(
      "Generated by opencode-file-editor-plus. Re-run after docs change.",
    ),
  );

  const missing = buildDocsIndex([{ path: "", title: "Ghost" }]);
  assert.ok(missing.includes("0 docs"));
  assert.ok(!missing.includes("Ghost"));

  const fallback = buildDocsIndex([{ path: "docs/guide.md", title: "" }]);
  assert.ok(fallback.includes("- [guide](../docs/guide.md)"));
});

const briefInput = {
  root: "/Users/me/proj",
  docs: [
    { path: "docs/guide.md", title: "Guide" },
    {
      path: "README.md",
      title: "README",
      headings: [
        { level: 1, text: "README", line: 1, slug: "readme" },
        { level: 2, text: "Overview", line: 3, slug: "overview" },
      ],
    },
  ],
  active: {
    path: "docs/guide.md",
    text: "# Guide\n\nBody line.\n",
  },
  generatedAt: "2026-12-16T10:00:00.000Z",
};

test("renderAgentBrief includes root, time, docs, headings and active text", () => {
  const brief = renderAgentBrief(briefInput);
  assert.ok(brief.includes("# Agent brief"));
  assert.ok(brief.includes("- Workspace root: `/Users/me/proj`"));
  assert.ok(brief.includes("- Generated: 2026-12-16T10:00:00.000Z"));
  assert.ok(brief.includes("- Docs: 2"));
  assert.ok(brief.includes("read the files from disk"));
  assert.ok(brief.includes(".opencode/docs-index.md"));
  assert.ok(brief.includes("1. `README.md` — README"));
  assert.ok(brief.includes("2. `docs/guide.md` — Guide"));
  assert.ok(brief.includes("Headings: README, Overview"));
  assert.ok(brief.includes("- Absolute path: `/Users/me/proj/docs/guide.md`"));
  assert.ok(brief.includes("- Title: Guide"));
  assert.ok(brief.includes("```md\n# Guide\n\nBody line.\n```"));
  assert.equal(renderAgentBrief(briefInput), brief);
});

test("renderAgentBrief normalizes Windows separators for root and active path", () => {
  const brief = renderAgentBrief({
    root: "C:\\Users\\me\\proj\\",
    docs: [],
    active: { path: "docs\\setup.md", text: "No heading here." },
    generatedAt: "2026-12-16T10:00:00.000Z",
  });
  assert.ok(brief.includes("- Workspace root: `C:/Users/me/proj`"));
  assert.ok(brief.includes("- Docs: 0"));
  assert.ok(brief.includes("No documents were provided."));
  assert.ok(brief.includes("- Absolute path: `C:/Users/me/proj/docs/setup.md`"));
  assert.ok(brief.includes("- Title: setup"));
  assert.ok(brief.includes("No heading here."));
});

test("renderAgentBrief truncates active text past 12000 characters with a note", () => {
  const longText = `${"A".repeat(12000)}TAIL_MARKER`;
  const brief = renderAgentBrief({
    root: "/Users/me/proj",
    docs: [],
    active: { path: "docs/long.md", text: longText },
    generatedAt: "2026-12-16T10:00:00.000Z",
  });
  assert.ok(brief.includes("Truncated"));
  assert.ok(brief.includes("12000"));
  assert.ok(brief.includes(String(longText.length)));
  assert.ok(brief.includes("A".repeat(12000)));
  assert.ok(!brief.includes("TAIL_MARKER"));

  const exact = renderAgentBrief({
    root: "/Users/me/proj",
    docs: [],
    active: { path: "docs/exact.md", text: "B".repeat(12000) },
    generatedAt: "2026-12-16T10:00:00.000Z",
  });
  assert.ok(!exact.includes("Truncated"));
  assert.ok(exact.includes("B".repeat(12000)));
});

test("renderAgentBrief fences active text that contains backticks safely", () => {
  const text = "# Code\n\n```js\nconst x = 1;\n```\n";
  const brief = renderAgentBrief({
    root: "/Users/me/proj",
    docs: [],
    active: { path: "docs/code.md", text },
    generatedAt: "2026-12-16T10:00:00.000Z",
  });
  assert.ok(brief.includes("````md\n"));
  assert.ok(brief.includes(text));
});

test("renderAgentBrief tolerates empty inputs and generates a time", () => {
  const brief = renderAgentBrief({ root: "", docs: [] });
  assert.ok(brief.includes("- Workspace root: _not set_"));
  assert.match(brief, /- Generated: \d{4}-\d{2}-\d{2}T/);
  assert.ok(brief.includes("- Docs: 0"));
});
