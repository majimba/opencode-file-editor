import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import {
  fileUrlForPath,
  parseWikiHref,
  rewriteMarkdownForPreview,
  slugifyHeading,
  wikiHref,
} from "./.build/markdown.mjs";
import { FUZZ } from "./fixtures/fuzz.mjs";

// The example tests pin the shapes we thought of; these run the rewrite and
// slug helpers over generated input so a new branch cannot silently break
// idempotence, code-fence protection or round-trips.

const FILES = [
  "/Users/tim/My Project/.opencode/guide.md",
  "/home/tim/repo/docs/a.md",
  "C:/Users/tim/My Rep/docs/guide.md",
  "~/repo/docs/guide.md",
];

const TOKENS = [
  "[Docs](../docs/a.md)",
  '[Docs](../docs/My%20Doc.md#Part "Title")',
  "![Img](<img/my pic.png>)",
  "![Chart](img/chart.png)",
  '[ref]: ../docs/b.md "Ref"',
  "[ref]: <my file.md> 'Single'",
  "[[Page]]",
  "[[Page|Label]]",
  "[[Page#Section|Label Two]]",
  "[[Sub/Other]]",
  "[[#Here|This section]]",
  "[[https://example.com]]",
  "`[no](x.md)`",
  "``[[NoWiki]]``",
  "```md\n[no](y.md)\n[[No]]\n```",
  "~~~\n![Also](also.png)\n~~~",
  "\\[escaped](x.md)",
  "[ext](https://example.com)",
  "[mail](mailto:a@b.co)",
  "[jump](#part)",
  "[already](file:///tmp/a.md)",
  "[win](C:/docs/a.md)",
  "[abs](/etc/hosts)",
  "[paren](sub/(a).md#s)",
  "[bare](rel.md \"A title\")",
  "plain words",
  "# Heading",
  "\n",
  " ",
  "(",
  ")",
  "[[",
  "]]",
  "`",
  "\\",
];

const markdownDoc = fc
  .array(fc.constantFrom(...TOKENS), { maxLength: 24 })
  .map((parts) => parts.join("\n"));

test("rewriteMarkdownForPreview is idempotent on generated documents", () => {
  fc.assert(
    fc.property(markdownDoc, fc.constantFrom(...FILES), (text, filePath) => {
      const once = rewriteMarkdownForPreview(text, filePath);
      const twice = rewriteMarkdownForPreview(once, filePath);
      assert.equal(
        twice,
        once,
        `not idempotent for ${filePath}: ${JSON.stringify(text)}`,
      );

      const wikiOnce = rewriteMarkdownForPreview(text, filePath, {
        wiki: () => "/Custom/Page.md",
      });
      const wikiTwice = rewriteMarkdownForPreview(wikiOnce, filePath, {
        wiki: () => "/Custom/Page.md",
      });
      assert.equal(wikiTwice, wikiOnce);
    }),
    FUZZ,
  );
});

test("rewriteMarkdownForPreview never changes a fenced code block", () => {
  const safeBody = fc
    .string({ maxLength: 120 })
    .filter(
      (body) =>
        !/(^|\n) {0,3}(`{3,}|~{3,})[ \t]*(\r?\n|$)/.test(body),
    );
  fc.assert(
    fc.property(safeBody, fc.constantFrom(...FILES), (body, filePath) => {
      const block = `\`\`\`md\n${body}\n\`\`\``;
      const input = `Before [a](before.md)\n\n${block}\n\nAfter [b](after.md)\n`;
      const out = rewriteMarkdownForPreview(input, filePath);
      assert.ok(
        out.includes(block),
        `fence body changed for ${filePath}: ${JSON.stringify(body)}`,
      );
      assert.ok(out.includes("file://"));
    }),
    FUZZ,
  );
});

test("wikiHref and parseWikiHref round-trip arbitrary paths and anchors", () => {
  fc.assert(
    fc.property(
      fc.string({ maxLength: 80 }),
      fc.string({ maxLength: 30 }),
      (path, anchor) => {
        const href = wikiHref(path, anchor);
        assert.ok(href.startsWith("wiki:"));
        assert.equal(
          href,
          `wiki:${encodeURIComponent(path)}${anchor ? `#${anchor}` : ""}`,
        );
        const parsed = parseWikiHref(href);
        assert.deepEqual(parsed, anchor ? { path, anchor } : { path });
      },
    ),
    FUZZ,
  );
});

test("fileUrlForPath encodes paths so the href decoder recovers them", () => {
  const part = fc
    .stringMatching(/^[A-Za-z0-9 _#?%().-]+$/)
    .map((value) => value.slice(0, 8))
    .filter((value) => value.length > 0);
  const posixPath = fc
    .array(part, { minLength: 1, maxLength: 4 })
    .map((parts) => `/${parts.join("/")}`);
  const windowsPath = fc
    .array(part, { minLength: 1, maxLength: 3 })
    .map((parts) => `C:/${parts.join("/")}`);
  fc.assert(
    fc.property(fc.oneof(posixPath, windowsPath), (path) => {
      const url = fileUrlForPath(path);
      assert.ok(url.startsWith("file:///"));
      const decoded = decodeURIComponent(url.slice("file://".length));
      const back = decoded.replace(/^\/[A-Za-z]:\//, (match) =>
        match.slice(1),
      );
      assert.equal(back, path);
    }),
    FUZZ,
  );
});

test("slugifyHeading only yields [a-z0-9-] with no edge hyphen", () => {
  fc.assert(
    fc.property(fc.string({ maxLength: 60 }), (text) => {
      const slug = slugifyHeading(text);
      assert.match(
        slug,
        /^[a-z0-9-]*$/,
        `slug ${JSON.stringify(slug)} from ${JSON.stringify(text)}`,
      );
      assert.equal(slug.startsWith("-"), false);
      assert.equal(slug.endsWith("-"), false);
      assert.equal(slugifyHeading(slug), slug);
    }),
    FUZZ,
  );
});
