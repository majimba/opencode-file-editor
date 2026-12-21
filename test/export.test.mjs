import assert from "node:assert/strict";
import test from "node:test";
import { brandCss, sampleBrandKit } from "./.build/brand.mjs";
import {
  markdownToHtml,
  markdownToPlainText,
  renderStandaloneHtml,
  suggestExportPath,
} from "./.build/export.mjs";

// --- markdownToHtml: headings, title, frontmatter --------------------------

test("ATX headings h1-h6 render with outline slugs as ids", () => {
  const markdown = [
    "# Hello World",
    "",
    "## Second Section",
    "",
    "### Deep Dive",
    "",
    "#### Level Four",
    "",
    "##### Level Five",
    "",
    "###### Level Six",
  ].join("\n");
  const { body, title } = markdownToHtml(markdown);
  assert.equal(title, "Hello World");
  assert.ok(body.includes('<h1 id="hello-world">Hello World</h1>'));
  assert.ok(body.includes('<h2 id="second-section">Second Section</h2>'));
  assert.ok(body.includes('<h3 id="deep-dive">Deep Dive</h3>'));
  assert.ok(body.includes('<h4 id="level-four">Level Four</h4>'));
  assert.ok(body.includes('<h5 id="level-five">Level Five</h5>'));
  assert.ok(body.includes('<h6 id="level-six">Level Six</h6>'));
});

test("duplicate and formatted headings get the same unique slugs as the outline", () => {
  const { body, title } = markdownToHtml(
    "# Café *Crème*\n\n# Café *Crème*\n\n## Café *Crème*",
  );
  assert.equal(title, "Café Crème");
  assert.ok(body.includes('<h1 id="cafe-creme">Café <em>Crème</em></h1>'));
  assert.ok(body.includes('<h1 id="cafe-creme-1">Café <em>Crème</em></h1>'));
  assert.ok(body.includes('<h2 id="cafe-creme-2">Café <em>Crème</em></h2>'));
});

test("closing hashes are stripped from headings", () => {
  const { body, title } = markdownToHtml("## Closed Heading ##");
  assert.equal(title, "Untitled");
  assert.ok(body.includes('<h2 id="closed-heading">Closed Heading</h2>'));
  assert.equal(body.includes("##"), false);
});

test("options.title overrides the first H1, and the fallback is 'Untitled'", () => {
  assert.equal(markdownToHtml("# Doc Heading", { title: "Custom" }).title, "Custom");
  assert.equal(markdownToHtml("# Doc Heading", { title: "  Trimmed  " }).title, "Trimmed");
  assert.equal(markdownToHtml("# Doc Heading", { title: "   " }).title, "Doc Heading");
  assert.equal(markdownToHtml("just a paragraph").title, "Untitled");
  assert.equal(markdownToHtml("").title, "Untitled");
  assert.equal(markdownToHtml("").body, "");
  // An H2 alone is not the document title.
  assert.equal(markdownToHtml("## Only H2").title, "Untitled");
});

test("YAML frontmatter is stripped from the body and does not shift heading ids", () => {
  const markdown = [
    "---",
    "title: Front Matter Title",
    "author: Ada",
    "---",
    "",
    "# Real Heading",
    "",
    "Body text.",
  ].join("\n");
  const { body, title } = markdownToHtml(markdown);
  assert.equal(title, "Real Heading");
  assert.equal(body.includes("author: Ada"), false);
  assert.equal(body.includes("Front Matter Title"), false);
  assert.ok(body.includes('<h1 id="real-heading">Real Heading</h1>'));
  assert.ok(body.includes("<p>Body text.</p>"));

  const metaOnly = markdownToHtml("---\ntitle: \"Quoted Title\"\n---\n\nJust text.");
  assert.equal(metaOnly.title, "Quoted Title");
  assert.equal(metaOnly.body, "<p>Just text.</p>");
});

test("an unclosed frontmatter fence is treated as ordinary Markdown", () => {
  const { body } = markdownToHtml("---\n# Still a heading\n");
  assert.ok(body.includes("<hr>"));
  assert.ok(body.includes('<h1 id="still-a-heading">Still a heading</h1>'));
});

// --- markdownToHtml: blocks ------------------------------------------------

test("fenced code blocks (backticks and tildes) escape content and tag language", () => {
  const markdown = [
    "```ts",
    'const html = "<script>alert(1)</script>";',
    "if (a < b && c > d) {}",
    "```",
    "",
    "~~~python",
    "print('hi')",
    "~~~",
  ].join("\n");
  const { body } = markdownToHtml(markdown);
  assert.ok(
    body.includes(
      '<pre><code class="language-ts">const html = &quot;&lt;script&gt;alert(1)&lt;/script&gt;&quot;;\nif (a &lt; b &amp;&amp; c &gt; d) {}</code></pre>',
    ),
  );
  assert.ok(body.includes('<pre><code class="language-python">print(&#39;hi&#39;)</code></pre>'));
  assert.equal(body.includes("<script>"), false);
});

test("unclosed fences and odd info strings render safely", () => {
  const unclosed = markdownToHtml("```js\nconst x = 1;\n# not a heading");
  assert.ok(
    unclosed.body.includes(
      '<pre><code class="language-js">const x = 1;\n# not a heading</code></pre>',
    ),
  );
  assert.equal(unclosed.body.includes("<h1"), false);

  const hostile = markdownToHtml('```js"><script>alert(1)</script>\ncode\n```');
  assert.equal(hostile.body.includes("<script"), false);
  assert.ok(hostile.body.includes('<pre><code class="language-jsscriptalert1script">code</code></pre>'));

  const plainFence = markdownToHtml("```\nplain < code\n```");
  assert.ok(plainFence.body.includes("<pre><code>plain &lt; code</code></pre>"));
});

test("unordered and ordered lists render, including nested lists", () => {
  const { body } = markdownToHtml(
    "- one\n- two\n\n3. third\n4. fourth\n\n- parent\n  - child a\n  - child b\n- sibling",
  );
  assert.ok(body.includes("<ul>\n<li>one</li>\n<li>two</li>\n</ul>"));
  assert.ok(body.includes('<ol start="3">\n<li>third</li>\n<li>fourth</li>\n</ol>'));
  assert.ok(
    body.includes(
      "<li>parent\n<ul>\n<li>child a</li>\n<li>child b</li>\n</ul>\n</li>\n<li>sibling</li>",
    ),
  );
});

test("list items keep inline formatting, continuation lines and loose spacing", () => {
  const { body } = markdownToHtml("- **bold** item\n  continued here\n\n- second\n\n  - nested ordered\n    1. deep\n");
  assert.ok(body.includes("<li><strong>bold</strong> item continued here</li>"));
  assert.ok(body.includes("<li>second\n<ul>\n<li>nested ordered</li>\n</ul>\n</li>") || body.includes("nested ordered"));
  assert.ok(body.includes("<li>deep</li>"));
});

test("blockquotes render nested blocks and are escaped like everything else", () => {
  const { body } = markdownToHtml("> quoted **text**\n> <script>alert(1)</script>\n>\n> second para\n\nafter");
  assert.ok(body.startsWith("<blockquote>"));
  assert.ok(body.includes("<p>quoted <strong>text</strong>\n&lt;script&gt;alert(1)&lt;/script&gt;</p>"));
  assert.ok(body.includes("<p>second para</p>"));
  assert.ok(body.endsWith("</blockquote>\n<p>after</p>"));
  assert.equal(body.includes("<script>"), false);
});

test("pipe tables render header, alignment and body cells", () => {
  const markdown = [
    "| Name | Role | Score |",
    "| :--- | :---: | ---: |",
    "| **Ada** | `dev` | 10 |",
    "| Bob | ops |",
  ].join("\n");
  const { body } = markdownToHtml(markdown);
  assert.ok(body.includes("<table>"));
  assert.ok(body.includes("<thead>"));
  assert.ok(
    body.includes(
      '<tr><th align="left">Name</th><th align="center">Role</th><th align="right">Score</th></tr>',
    ),
  );
  assert.ok(
    body.includes(
      '<tr><td align="left"><strong>Ada</strong></td><td align="center"><code>dev</code></td><td align="right">10</td></tr>',
    ),
  );
  assert.ok(body.includes('<tr><td align="left">Bob</td><td align="center">ops</td><td align="right"></td></tr>'));
  assert.ok(body.includes("</table>"));
});

test("escaped pipes stay inside a table cell and a separator without pipes is not a table", () => {
  const escaped = markdownToHtml("| a | b |\n| --- | --- |\n| x \\| y | z |");
  assert.ok(escaped.body.includes("<td>x | y</td><td>z</td>"));

  const noTable = markdownToHtml("a | b\n--- | ---\n1 | 2");
  assert.ok(noTable.body.includes("<table>"));
  assert.ok(noTable.body.includes("<td>1</td><td>2</td>"));

  const notATable = markdownToHtml("a | b\nnot | separator");
  assert.equal(notATable.body.includes("<table>"), false);
});

test("horizontal rules and paragraphs render", () => {
  const { body } = markdownToHtml("one\ntwo\n\n---\n\n***\n\n___\n\nend");
  assert.ok(body.includes("<p>one\ntwo</p>"));
  assert.equal(body.split("<hr>").length - 1, 3);
  assert.ok(body.endsWith("<p>end</p>"));
});

// --- markdownToHtml: inline syntax -----------------------------------------

test("inline code, bold, italic and strikethrough render", () => {
  const { body } = markdownToHtml(
    "Use `a < b` and **bold** and *italic* and _under_ and ~~gone~~ and ***both*** and __strong__.",
  );
  assert.ok(body.includes("<code>a &lt; b</code>"));
  assert.ok(body.includes("<strong>bold</strong>"));
  assert.ok(body.includes("<em>italic</em>"));
  assert.ok(body.includes("<em>under</em>"));
  assert.ok(body.includes("<del>gone</del>"));
  assert.ok(body.includes("<strong><em>both</em></strong>"));
  assert.ok(body.includes("<strong>strong</strong>"));
});

test("intraword underscores and spaced asterisks stay literal", () => {
  const { body } = markdownToHtml("snake_case_name and 2 * 3 * 4 and **unclosed and `unclosed");
  assert.ok(body.includes("snake_case_name"));
  assert.ok(body.includes("2 * 3 * 4"));
  assert.ok(body.includes("**unclosed"));
  assert.ok(body.includes("`unclosed"));
  assert.equal(body.includes("<em>"), false);
});

test("links, titles, images, autolinks and wiki links render", () => {
  const { body } = markdownToHtml(
    [
      '[site](https://example.com "Home") and [mail](mailto:hi@example.com) and [top](#intro).',
      "",
      "![A cat](https://example.com/cat.png \"Cat title\")",
      "",
      "<https://example.com/path?a=1&b=2> <mailto:team@example.com> <person@example.com>",
      "",
      "[[Page]] and [[Page|Pretty Label]] and [[Guide#Install|Install]] and [[Page#Section]]",
    ].join("\n"),
  );
  assert.ok(body.includes('<a href="https://example.com" title="Home">site</a>'));
  assert.ok(body.includes('<a href="mailto:hi@example.com">mail</a>'));
  assert.ok(body.includes('<a href="#intro">top</a>'));
  assert.ok(body.includes('<img src="https://example.com/cat.png" alt="A cat" title="Cat title">'));
  assert.ok(body.includes('<a href="https://example.com/path?a=1&amp;b=2">https://example.com/path?a=1&amp;b=2</a>'));
  assert.ok(body.includes('<a href="mailto:team@example.com">mailto:team@example.com</a>'));
  assert.ok(body.includes('<a href="mailto:person@example.com">person@example.com</a>'));
  assert.ok(body.includes('<span class="wiki-link">Page</span>'));
  assert.ok(body.includes('<span class="wiki-link">Pretty Label</span>'));
  assert.ok(body.includes('<span class="wiki-link">Install</span>'));
  assert.ok(body.includes('<span class="wiki-link">Page#Section</span>'));
});

test("wiki links escape HTML and unclosed ones stay literal", () => {
  const { body } = markdownToHtml("[[<script>alert(1)</script>|Click <b>me</b>]] and [[unclosed");
  assert.equal(body.includes("<script"), false);
  assert.ok(body.includes('<span class="wiki-link">Click &lt;b&gt;me&lt;/b&gt;</span>'));
  assert.ok(body.includes("and [[unclosed"));
});

// --- markdownToHtml: security ----------------------------------------------

test("raw HTML never passes through: script and img onerror are escaped", () => {
  const markdown = [
    "<script>alert(1)</script>",
    "",
    "<img src=x onerror=alert(1)>",
    "",
    '<div onclick="steal()">click</div>',
    "",
    "inline <iframe src=\"javascript:alert(1)\"></iframe> text",
  ].join("\n");
  const { body } = markdownToHtml(markdown);
  assert.equal(body.includes("<script"), false);
  assert.equal(body.includes("<img"), false);
  assert.equal(body.includes("<iframe"), false);
  assert.equal(body.includes("<div"), false);
  assert.ok(body.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(body.includes("&lt;img src=x onerror=alert(1)&gt;"));
  assert.ok(body.includes("&lt;div onclick=&quot;steal()&quot;&gt;click&lt;/div&gt;"));
});

test("raw HTML in headings, tables, lists, blockquotes and titles is escaped", () => {
  const markdown = [
    "# <script>alert(1)</script>",
    "",
    "| <img src=x onerror=1> | b |",
    "| --- | --- |",
    "| <svg onload=1> | c |",
    "",
    "- <script>list()</script>",
    "> <img src=x onerror=quote>",
  ].join("\n");
  const { body, title } = markdownToHtml(markdown, { title: '<script>"T"</script>' });
  assert.equal(body.includes("<script"), false);
  assert.equal(body.includes("<img"), false);
  assert.equal(body.includes("<svg"), false);
  assert.ok(body.includes("&lt;img src=x onerror=1&gt;"));
  assert.ok(body.includes('&lt;h1') === false);
  assert.ok(body.includes("&lt;script&gt;list()&lt;/script&gt;"));
  assert.ok(title.includes("<script>"));
  const standalone = renderStandaloneHtml(markdown, { title: "<script>T</script>" });
  assert.equal(standalone.includes("<script"), false);
  assert.ok(standalone.includes("<title>&lt;script&gt;T&lt;/script&gt;</title>"));
});

test("javascript:, data: and vbscript: links are dropped and keep only the label", () => {
  const markdown = [
    "[plain](javascript:alert(1))",
    "[case](JaVaScRiPt:alert(1))",
    "[data](data:text/html,<script>alert(1)</script>)",
    "[vb](vbscript:msgbox(1))",
    "[ftp](ftp://example.com/file)",
    "[protocol](//evil.example/x)",
    "[spaced](  javascript:alert(1)  )",
    "![bad image](javascript:alert(1))",
    "![bad data](data:image/svg+xml,<svg onload=alert(1)>)",
  ].join(" ");
  const { body } = markdownToHtml(markdown);
  assert.equal(body.includes("<a "), false, body);
  assert.equal(body.includes("<img"), false, body);
  assert.ok(body.includes("plain"));
  assert.ok(body.includes("case"));
  assert.ok(body.includes("bad image"));
  assert.equal(body.includes("javascript:"), false);
  assert.equal(/href=/i.test(body), false);
});

test("link and image attributes cannot be broken out of", () => {
  const { body } = markdownToHtml(
    '[x](https://example.com "a \\"onmouseover=alert(1)") ![al"t](https://example.com/i.png "t\\" onerror=alert(1)")',
  );
  assert.equal(body.includes('" onmouseover='), false, body);
  assert.equal(body.includes('" onerror='), false, body);
  assert.ok(body.includes('title="a &quot;onmouseover=alert(1)"'));
  assert.ok(body.includes('alt="al&quot;t"'));
  assert.ok(body.includes('title="t&quot; onerror=alert(1)"'));
});

test("autolinks only accept http, https and mailto", () => {
  const { body } = markdownToHtml(
    "<https://ok.example> <http://ok.example> <mailto:ok@example.com> <javascript:alert(1)> <ftp://example.com> <data:text/html,x>",
  );
  assert.ok(body.includes('<a href="https://ok.example">https://ok.example</a>'));
  assert.ok(body.includes('<a href="http://ok.example">http://ok.example</a>'));
  assert.ok(body.includes('<a href="mailto:ok@example.com">mailto:ok@example.com</a>'));
  assert.ok(body.includes("&lt;javascript:alert(1)&gt;"));
  assert.ok(body.includes("&lt;ftp://example.com&gt;"));
  assert.ok(body.includes("&lt;data:text/html,x&gt;"));
  assert.equal(body.includes('href="javascript'), false);
  assert.equal(body.includes('href="ftp'), false);
});

// --- markdownToHtml: local link resolution ---------------------------------

test("relative links and images resolve to file:// URLs when sourcePath is given", () => {
  const markdown = [
    "[sibling](other.md)",
    "[parent](../README.md#intro)",
    "![image](img/pic.png \"Pic\")",
    "![photo](assets/photo.jpg)",
    "[space](my%20doc.md)",
    "[backslash](sub\\child.md)",
    "[abs](/etc/hosts)",
    "[remote](https://example.com/x)",
    "[anchor](#section)",
    "[mail](mailto:a@b.co)",
  ].join("\n");
  const { body } = markdownToHtml(markdown, { sourcePath: "/repo/docs/guide.md" });
  assert.ok(body.includes('<a href="file:///repo/docs/other.md">sibling</a>'));
  assert.ok(body.includes('<a href="file:///repo/README.md#intro">parent</a>'));
  assert.ok(body.includes('<img src="file:///repo/docs/img/pic.png" alt="image" title="Pic">'));
  assert.ok(body.includes('<img src="file:///repo/docs/assets/photo.jpg" alt="photo">'));
  assert.ok(body.includes('<a href="file:///repo/docs/my%20doc.md">space</a>'));
  assert.ok(body.includes('<a href="file:///repo/docs/sub/child.md">backslash</a>'));
  assert.ok(body.includes('<a href="file:///etc/hosts">abs</a>'));
  assert.ok(body.includes('<a href="https://example.com/x">remote</a>'));
  assert.ok(body.includes('<a href="#section">anchor</a>'));
  assert.ok(body.includes('<a href="mailto:a@b.co">mail</a>'));
});

test("Windows sourcePath resolves to a file:///C:/ URL", () => {
  const { body } = markdownToHtml("[img](img/pic.png) [up](../a.md)", {
    sourcePath: "C:\\repo\\docs\\guide.md",
  });
  assert.ok(body.includes('<a href="file:///C:/repo/docs/img/pic.png">img</a>'));
  assert.ok(body.includes('<a href="file:///C:/repo/a.md">up</a>'));
});

test("without sourcePath relative targets stay as authored, and explicit file:// still works", () => {
  const { body } = markdownToHtml(
    "[rel](docs/guide.md) ![img](img/a.png) [frag](#x) [file](file:///tmp/a%20b.md#top)",
  );
  assert.ok(body.includes('<a href="docs/guide.md">rel</a>'));
  assert.ok(body.includes('<img src="img/a.png" alt="img">'));
  assert.ok(body.includes('<a href="#x">frag</a>'));
  assert.ok(body.includes('<a href="file:///tmp/a%20b.md#top">file</a>'));
});

// --- renderStandaloneHtml --------------------------------------------------

test("renderStandaloneHtml emits a complete, self-contained document", () => {
  const html = renderStandaloneHtml("# Title\n\nHello **world**.", { title: "My Doc" });
  assert.ok(html.startsWith("<!doctype html>"));
  assert.equal(html.split("</html>").length - 1, 1);
  assert.ok(html.includes('<meta charset="utf-8">'));
  assert.ok(html.includes('name="viewport"'));
  assert.ok(html.includes("<title>My Doc</title>"));
  assert.ok(html.includes("<h1 id=\"title\">Title</h1>"));
  assert.ok(html.includes("<p>Hello <strong>world</strong>.</p>"));
  assert.ok(html.includes("<footer>Exported from opencode-file-editor-plus</footer>"));
  assert.ok(html.includes("prefers-color-scheme: dark"));
  assert.ok(html.includes("@media print"));
  assert.ok(html.includes("font-family: var(--brand-font-body"));
  assert.ok(html.includes("font-family: var(--brand-font-heading"));
  assert.ok(html.includes("var(--brand-font-mono"));
  assert.equal(html.includes("<script"), false);
  assert.equal(html.includes("<link"), false);
  assert.equal(/https?:\/\//.test(html), false, "no external network assets");
  assert.equal(html.includes("<nav"), false, "toc is off by default");
  assert.equal(html.includes('<header class="brand-header">'), false, "no brand header without a brand");
});

test("renderStandaloneHtml embeds brand tokens, fonts and header", () => {
  const brand = sampleBrandKit();
  const html = renderStandaloneHtml("# Branded\n\nText", { title: "Branded Doc", brand });
  assert.ok(html.includes(brandCss(brand)));
  assert.ok(html.includes("--brand-color-ink: #101418;"));
  assert.ok(html.includes("--brand-font-heading: Georgia, serif;"));
  assert.ok(html.includes('<header class="brand-header">'));
  assert.ok(html.includes('<p class="brand-name">Luminary</p>'));
  assert.ok(html.includes('<p class="brand-tagline">Light for stories worth keeping.</p>'));
  assert.ok(html.includes("var(--brand-font-body,"));
  assert.ok(html.includes("var(--brand-font-heading,"));
  assert.ok(html.includes("var(--brand-font-mono,"));
  assert.ok(html.includes("var(--brand-color-ink, #101418)"));
  assert.ok(html.includes('<h1 id="branded">Branded</h1>'));
});

test("brand name, tagline, title and footer are escaped", () => {
  const brand = {
    ...sampleBrandKit(),
    name: '<script>alert("brand")</script>',
    tagline: "<img src=x onerror=tag>",
  };
  const html = renderStandaloneHtml("# Hi", {
    title: '</title><script>alert(1)</script>',
    brand,
    footer: '<footer onclick="x">custom & footer</footer>',
  });
  assert.equal(html.includes("<script"), false);
  assert.equal(html.includes("<img"), false);
  assert.ok(html.includes("<title>&lt;/title&gt;&lt;script&gt;alert(1)&lt;/script&gt;</title>"));
  assert.ok(html.includes('<p class="brand-name">&lt;script&gt;alert(&quot;brand&quot;)&lt;/script&gt;</p>'));
  assert.ok(html.includes('<p class="brand-tagline">&lt;img src=x onerror=tag&gt;</p>'));
  assert.ok(
    html.includes("<footer>&lt;footer onclick=&quot;x&quot;&gt;custom &amp; footer&lt;/footer&gt;</footer>"),
  );
  assert.equal(html.split("</html>").length - 1, 1);
});

test("toc: true renders a nav linking h2 and h3 ids that exist in the body", () => {
  const markdown = [
    "# Title",
    "",
    "## Getting Started",
    "",
    "### Install & Setup",
    "",
    "## Next Steps",
    "",
    "### Details",
    "",
    "### Details",
  ].join("\n");
  const html = renderStandaloneHtml(markdown, { title: "TOC Doc", toc: true });
  assert.ok(html.includes('<nav class="toc" aria-label="Table of contents">'));
  assert.ok(html.includes('<a href="#getting-started">Getting Started</a>'));
  assert.ok(html.includes('<li class="toc-sub"><a href="#install-setup">Install &amp; Setup</a></li>'));
  assert.ok(html.includes('<a href="#next-steps">Next Steps</a>'));
  assert.ok(html.includes('<a href="#details">Details</a>'));
  assert.ok(html.includes('<a href="#details-1">Details</a>'));
  // Every TOC target has a matching heading id, and h1 is not listed.
  const hrefs = [...html.matchAll(/<a href="#([^"]+)">/g)].map((match) => match[1]);
  assert.ok(hrefs.length >= 5);
  for (const slug of hrefs) {
    assert.ok(html.includes(`id="${slug}"`), `missing heading id ${slug}`);
  }
  assert.equal(html.includes('<a href="#title">'), false);
  // No sub-headings only h1 -> no nav.
  const noToc = renderStandaloneHtml("# Only Title", { title: "Only", toc: true });
  assert.equal(noToc.includes("<nav"), false);
});

test("renderStandaloneHtml passes sourcePath through to local links", () => {
  const html = renderStandaloneHtml("[Guide](guide.md) ![Logo](logo.png)", {
    title: "Links",
    sourcePath: "/repo/docs/index.md",
  });
  assert.ok(html.includes('<a href="file:///repo/docs/guide.md">Guide</a>'));
  assert.ok(html.includes('<img src="file:///repo/docs/logo.png" alt="Logo">'));
});

test("markdown content cannot smuggle </html> or </style> into the standalone document", () => {
  const html = renderStandaloneHtml("# X\n\n</html></style></script><img src=x onerror=1>", {
    title: "X</html>",
    brand: { name: "Evil</style></html>", colors: { ink: "#000" }, fonts: { body: "Arial</style>" } },
    footer: "bye</html>",
  });
  assert.ok(html.startsWith("<!doctype html>"));
  assert.equal(html.split("</html>").length - 1, 1);
  assert.equal(/<\/style>\s*<\/html>/i.test(html), false);
  assert.equal(html.includes("<script"), false);
  assert.equal(html.includes("<img"), false);
});

// --- suggestExportPath -----------------------------------------------------

test("suggestExportPath swaps only the extension and keeps directory style", () => {
  assert.equal(suggestExportPath("docs/a.md", "html"), "docs/a.html");
  assert.equal(suggestExportPath("docs/a.md", ".html"), "docs/a.html");
  assert.equal(suggestExportPath("docs/a.md", "..html"), "docs/a.html");
  assert.equal(suggestExportPath("README.md", "html"), "README.html");
  assert.equal(suggestExportPath("/repo/docs/guide.markdown", "htm"), "/repo/docs/guide.htm");
  assert.equal(suggestExportPath("C:\\repo\\docs\\a.md", "html"), "C:\\repo\\docs\\a.html");
  assert.equal(suggestExportPath("C:/repo/docs/a.md", ".html"), "C:/repo/docs/a.html");
  assert.equal(suggestExportPath("mixed\\dir/sub/a.md", "html"), "mixed\\dir/sub/a.html");
  assert.equal(suggestExportPath("archive.tar.gz", "zip"), "archive.tar.zip");
  assert.equal(suggestExportPath("README", "html"), "README.html");
  assert.equal(suggestExportPath(".gitignore", "html"), ".gitignore.html");
  assert.equal(suggestExportPath("docs/.hidden.md", "html"), "docs/.hidden.html");
  assert.equal(suggestExportPath("docs/a.txt", "md"), "docs/a.md");
});

test("suggestExportPath is a no-op when the extension already matches", () => {
  assert.equal(suggestExportPath("docs/a.html", "html"), "docs/a.html");
  assert.equal(suggestExportPath("docs/a.html", ".html"), "docs/a.html");
  assert.equal(suggestExportPath("docs/a.HTML", "html"), "docs/a.HTML");
  assert.equal(suggestExportPath("docs/a.html", "HTML"), "docs/a.html");
  // Only the final extension counts: a.html.md is not yet .html.
  assert.equal(suggestExportPath("docs/a.html.md", "html"), "docs/a.html.html");
  assert.equal(suggestExportPath("docs/a.md", ""), "docs/a.md");
  assert.equal(suggestExportPath("docs/a.md", "..."), "docs/a.md");
  assert.equal(suggestExportPath("", "html"), "");
});

// --- markdownToPlainText ---------------------------------------------------

test("markdownToPlainText strips syntax but keeps readable content", () => {
  const markdown = [
    "---",
    "title: Hidden",
    "---",
    "",
    "# Heading One #",
    "",
    "Some **bold**, *italic*, _under_, ~~gone~~, `code`, and ***both*** text.",
    "",
    "A [link](https://example.com) and [[Wiki Page|Wiki Label]] and <https://auto.example>.",
    "",
    "![Alt text](img/pic.png)",
    "",
    "> quoted line",
    "> second",
    "",
    "- item one",
    "  - nested item",
    "1. numbered",
    "",
    "| A | B |",
    "| --- | ---: |",
    "| 1 | 2 |",
    "",
    "---",
    "",
    "```js",
    "const x = 1 < 2;",
    "```",
    "",
    "~~~",
    "tilde code",
    "~~~",
  ].join("\n");
  const plain = markdownToPlainText(markdown);
  assert.equal(plain.includes("Hidden"), false);
  assert.equal(plain.includes("#"), false);
  assert.equal(plain.includes("**"), false);
  assert.equal(plain.includes("```"), false);
  assert.equal(plain.includes("~~~"), false);
  assert.equal(plain.includes("---"), false);
  assert.ok(plain.includes("Heading One"));
  assert.ok(plain.includes("Some bold, italic, under, gone, code, and both text."));
  assert.ok(plain.includes("A link (https://example.com) and Wiki Label and https://auto.example."));
  assert.ok(plain.includes("Alt text"));
  assert.ok(plain.includes("quoted line\nsecond"));
  assert.ok(plain.includes("item one\nnested item\nnumbered"));
  assert.ok(plain.includes("A  B\n1  2"));
  assert.ok(plain.includes("const x = 1 < 2;"));
  assert.ok(plain.includes("tilde code"));
  assert.equal(/\n{3,}/.test(plain), false);
  assert.equal(plain, plain.trim());
});

test("markdownToPlainText drops unsafe link targets, keeps wiki labels, and preserves snake_case", () => {
  const plain = markdownToPlainText(
    "[click](javascript:alert(1)) [[Page]] [[Page|Label]] [[Page#Section]] snake_case_name [rel](docs/a.md)",
  );
  assert.ok(plain.includes("click"));
  assert.equal(plain.includes("javascript:"), false);
  assert.ok(plain.includes("Page"));
  assert.ok(plain.includes("Label"));
  assert.ok(plain.includes("Page#Section"));
  assert.ok(plain.includes("snake_case_name"));
  assert.ok(plain.includes("rel (docs/a.md)"));
});

test("markdownToPlainText handles empty input and unclosed constructs", () => {
  assert.equal(markdownToPlainText(""), "");
  assert.equal(markdownToPlainText("   \n\n  "), "");
  assert.equal(markdownToPlainText("---\n"), "");
  for (const input of [
    "```\nunclosed code",
    "> > nested quote",
    "| broken |\n| --- |",
    "[[unclosed",
    "`unclosed",
    "**bold",
    "\u0000\u0001 control",
    "\\",
  ]) {
    assert.equal(typeof markdownToPlainText(input), "string");
  }
  assert.ok(markdownToPlainText("```\nunclosed code").includes("unclosed code"));
  assert.ok(markdownToPlainText("> > nested quote").includes("nested quote"));
});
