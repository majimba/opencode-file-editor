import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import {
  markdownToHtml,
  markdownToPlainText,
  renderStandaloneHtml,
  suggestExportPath,
} from "./.build/export.mjs";
import { FUZZ } from "./fixtures/fuzz.mjs";

// The export renders whatever a workspace Markdown file contains. Examples
// cover the shapes we thought of; these properties cover hostile strings,
// broken fences and arbitrary token values we did not.

const TOKENS = [
  "# ",
  "## ",
  "### ",
  "#### ",
  "- ",
  "* ",
  "1. ",
  "> ",
  "```",
  "```js\n",
  "~~~\n",
  "| ",
  " | ",
  " |\n",
  "| --- | --- |\n",
  "*",
  "**",
  "_",
  "~~",
  "`",
  "[",
  "]",
  "(",
  ")",
  "![",
  "[[",
  "]]",
  "|",
  "<script>",
  "</script>",
  '<img src=x onerror=alert(1)>',
  "<https://e.co>",
  "javascript:alert(1)",
  "https://e.co/x",
  "file:///tmp/a%20b.md",
  "\\",
  "\n",
  "\n\n",
  "text",
  " ",
  "&",
  '"',
  "'",
  "---\n",
  "---",
  "title: x\n",
];

const markdownish = fc
  .array(fc.constantFrom(...TOKENS), { maxLength: 40 })
  .map((parts) => parts.join(""));

const arbitraryMarkdown = fc.oneof(
  fc.string({ maxLength: 100 }),
  markdownish,
  fc.jsonValue({ maxDepth: 2 }).map((value) => JSON.stringify(value)),
);

const htmlUnescape = (text) =>
  text
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&");

const IMG_TAG = /^<img src="[^"<>]*" alt="[^"<>]*"(?: title="[^"<>]*")?>$/;

/** Drops whitespace and control characters the way a browser URL parser does. */
function compactUrl(value) {
  let out = "";
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    if (code > 32 && code !== 127) out += ch;
  }
  return out.toLowerCase();
}

function assertSafeFragment(body) {
  assert.equal(/<script/i.test(body), false, `raw <script in: ${body}`);
  for (const match of body.matchAll(/<img\b[^>]*>/gi)) {
    assert.match(match[0], IMG_TAG, `unexpected <img tag: ${match[0]}`);
    assert.equal(/\son[a-z]+\s*=/i.test(match[0].replace(/"[^"]*"/g, '""')), false);
  }
  for (const match of body.matchAll(/<img\b/gi)) {
    const rest = body.slice(match.index);
    const tag = rest.slice(0, rest.indexOf(">") + 1);
    assert.match(tag, IMG_TAG, `unexpected <img tag: ${tag}`);
  }
  for (const match of body.matchAll(/(?:href|src)="([^"]*)"/g)) {
    const url = compactUrl(htmlUnescape(match[1] ?? ""));
    assert.equal(
      /^(?:javascript|vbscript|data):/.test(url),
      false,
      `dangerous URL emitted: ${match[1]}`,
    );
  }
}

test("markdownToHtml never emits raw <script or forged <img tags from arbitrary input", () => {
  fc.assert(
    fc.property(arbitraryMarkdown, (markdown) => {
      const result = markdownToHtml(markdown);
      assert.equal(typeof result.body, "string");
      assert.equal(typeof result.title, "string");
      assertSafeFragment(result.body);
    }),
    FUZZ,
  );
});

test("raw HTML payloads stay escaped inside headings, paragraphs, lists, quotes, tables and code", () => {
  fc.assert(
    fc.property(fc.string({ maxLength: 50 }), (payload) => {
      const p = payload.replace(/[\r\n]/g, " ");
      const cell = p.replaceAll("|", "/");
      const code = p.replaceAll("`", "'");
      const markdown = [
        `# ${p}`,
        "",
        `Para ${p} end.`,
        "",
        `- item ${p}`,
        "",
        `> quote ${p}`,
        "",
        `| ${cell} | b |`,
        "| --- | --- |",
        `| ${cell} | c |`,
        "",
        "```",
        code,
        "```",
      ].join("\n");
      const { body } = markdownToHtml(markdown);
      assertSafeFragment(body);
      assert.ok(body.includes("<table>"));
      assert.ok(body.includes("<blockquote>"));
      assert.ok(body.includes("<ul>"));
    }),
    FUZZ,
  );
});

test("hostile link and image targets never produce executable URLs", () => {
  const scheme = fc.constantFrom(
    "javascript:alert(1)",
    "JAVASCRIPT:alert(1)",
    " javascript:alert(1)",
    "java\tscript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
  );
  const target = fc.oneof(
    scheme,
    scheme.map((value) => `<${value}>`),
    fc.string({ maxLength: 30 }),
  );
  fc.assert(
    fc.property(
      fc.string({ maxLength: 20 }),
      target,
      fc.constantFrom("link", "image", "auto"),
      (label, url, kind) => {
        const safeLabel = label.replace(/[[\]<>\r\n]/g, "x");
        const safeUrl = url.replace(/[<>\r\n]/g, "y");
        const markdown =
          kind === "link"
            ? `[${safeLabel}](${safeUrl})`
            : kind === "image"
              ? `![${safeLabel}](${safeUrl})`
              : `<${safeUrl}>`;
        const { body } = markdownToHtml(markdown, { sourcePath: "/repo/docs/a.md" });
        assertSafeFragment(body);
      },
    ),
    FUZZ,
  );
});

test("fenced code content round-trips escaped for arbitrary text", () => {
  const linesArb = fc
    .array(
      fc.string({ maxLength: 24 }).map((line) => line.replace(/[\r\n]/g, " ")),
      { maxLength: 5 },
    )
    .filter((lines) => lines.every((line) => !/^ {0,3}(?:`{3,}|~{3,})/.test(line)));
  fc.assert(
    fc.property(
      linesArb,
      fc.constantFrom("```", "````", "~~~", "~~~~"),
      fc.constantFrom("", "js", "ts", "c++"),
      (lines, fence, language) => {
        const content = lines.join("\n");
        const markdown = `${fence}${language}\n${content}\n${fence}\n`;
        const { body } = markdownToHtml(markdown);
        const match = /^<pre><code(?: class="language-([A-Za-z0-9_+-]+)")?>([\s\S]*)<\/code><\/pre>$/.exec(
          body,
        );
        assert.ok(match, `unexpected code block output: ${body}`);
        if (language) assert.equal(match[1], language.replace(/[^A-Za-z0-9_+-]/g, ""));
        assert.equal(htmlUnescape(match[2]), content);
        assert.equal(/<script/i.test(body), false);
        assert.equal(body.includes("<img"), false);
      },
    ),
    FUZZ,
  );
});

test("renderStandaloneHtml starts with the doctype and has exactly one </html> and </style>", () => {
  const brandLike = fc.record({
    name: fc.string({ maxLength: 30 }),
    tagline: fc.option(fc.string({ maxLength: 30 }), { nil: undefined }),
    colors: fc.dictionary(
      fc.string({ maxLength: 12 }),
      fc.constantFrom(
        "#101418",
        "#fff",
        "rgb(1, 2, 3)",
        "red; } </style><script>alert(1)</script>",
        "</style></html>",
      ),
      { maxKeys: 4 },
    ),
    fonts: fc.record(
      {
        heading: fc.string({ maxLength: 40 }),
        body: fc.string({ maxLength: 40 }),
        mono: fc.string({ maxLength: 40 }),
      },
      { requiredKeys: [] },
    ),
  });
  fc.assert(
    fc.property(
      arbitraryMarkdown,
      fc.oneof(fc.constant(""), fc.constant("</html>"), fc.constant("</style></html>")),
      fc.string({ maxLength: 30 }),
      fc.boolean(),
      fc.oneof(fc.constant(undefined), fc.constant(""), fc.string({ maxLength: 30 })),
      fc.oneof(fc.constant(undefined), brandLike),
      (markdown, extraTitle, footer, toc, customFooter, brand) => {
        const options = { title: `Doc ${extraTitle}` };
        if (toc) options.toc = true;
        if (customFooter !== undefined) options.footer = customFooter;
        if (brand !== undefined) options.brand = brand;
        const html = renderStandaloneHtml(markdown, options);
        assert.ok(html.startsWith("<!doctype html>"), html.slice(0, 40));
        assert.equal(html.split("</html>").length - 1, 1, "expected exactly one </html>");
        assert.equal(html.split("</style>").length - 1, 1, "expected exactly one </style>");
        assert.equal(/<script/i.test(html), false, "raw <script leaked into document");
        assert.ok(html.includes('<meta charset="utf-8">'));
        assert.ok(html.includes("prefers-color-scheme: dark"));
        assert.ok(html.includes("@media print"));
        assert.ok(html.trimEnd().endsWith("</html>"));
      },
    ),
    FUZZ,
  );
});

test("standalone body never leaks executable markup from markdown", () => {
  fc.assert(
    fc.property(arbitraryMarkdown, (markdown) => {
      const html = renderStandaloneHtml(markdown, {
        title: "T",
        sourcePath: "/repo/docs/a.md",
        toc: true,
      });
      const body = html.slice(html.indexOf("<body>"), html.lastIndexOf("</body>"));
      assertSafeFragment(body);
    }),
    FUZZ,
  );
});

test("suggestExportPath replaces only the extension and is idempotent", () => {
  const dirArb = fc.constantFrom(
    "",
    "docs/",
    "a/b/",
    "C:\\repo\\docs\\",
    "C:/repo/docs/",
    "/abs/dir/",
    "mixed\\dir/sub/",
  );
  const nameArb = fc.stringMatching(/^[A-Za-z0-9_-]{1,8}$/);
  const extArb = fc.constantFrom("html", "htm", "pdf", "txt", "json");
  const oldExtArb = fc.constantFrom("", "md", "markdown", "txt");
  fc.assert(
    fc.property(dirArb, nameArb, oldExtArb, extArb, (dir, name, oldExt, newExt) => {
      const path = oldExt ? `${dir}${name}.${oldExt}` : `${dir}${name}`;
      const out = suggestExportPath(path, newExt);
      const withDot = suggestExportPath(path, `.${newExt}`);
      assert.equal(out, withDot);
      assert.equal(out, `${dir}${name}.${newExt}`);
      assert.equal(out.slice(0, dir.length), dir, "directory or slash style changed");
      assert.equal(out.slice(dir.length), `${name}.${newExt}`);
      assert.equal(suggestExportPath(out, newExt), out, "not idempotent");
      assert.equal(suggestExportPath(out, `.${newExt}`), out);
      if (oldExt && oldExt.toLowerCase() === newExt.toLowerCase()) {
        assert.equal(out, path, "same extension should be a no-op");
      }
      if (!oldExt) assert.ok(out.startsWith(path));
    }),
    FUZZ,
  );
});

test("markdownToPlainText never throws, leaves no fence markers and collapses blank lines", () => {
  fc.assert(
    fc.property(arbitraryMarkdown, (markdown) => {
      const plain = markdownToPlainText(markdown);
      assert.equal(typeof plain, "string");
      assert.equal(/^[ \t]*(?:`{3,}|~{3,})/m.test(plain), false, `fence marker left in: ${plain}`);
      assert.equal(/\n{3,}/.test(plain), false, "extra blank lines were not collapsed");
      assert.equal(plain, plain.trim());
    }),
    FUZZ,
  );
});

test("markdownToPlainText turns links into `label (url)` and keeps wiki labels", () => {
  const labelArb = fc
    .stringMatching(/^[A-Za-z0-9 ]{1,14}$/)
    .map((value) => value.replace(/ {2,}/g, " ").trim())
    .filter((value) => value.length > 0);
  const slugArb = fc.stringMatching(/^[a-z0-9-]{1,10}$/);
  fc.assert(
    fc.property(labelArb, slugArb, (label, slug) => {
      const url = `https://example.com/${slug}`;
      const plain = markdownToPlainText(`See [${label}](${url}) and [[Page|${label}]].`);
      assert.equal(plain, `See ${label} (${url}) and ${label}.`);
    }),
    FUZZ,
  );
});
