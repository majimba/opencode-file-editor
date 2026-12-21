import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import {
  filterDocs,
  relativeDocLink,
  sortDocPaths,
  isDocPath,
} from "./.build/docs.mjs";
import { canonicalPath } from "./.build/paths.mjs";
import { FUZZ } from "./fixtures/fuzz.mjs";

// Docs ordering, filtering and link building are pure list/string helpers the
// navigator leans on for every render. These properties cover the combinations
// the example tests do not spell out.

const segment = fc
  .stringMatching(/^[A-Za-z0-9][A-Za-z0-9._-]*$/)
  .map((value) => value.slice(0, 8));

const docPath = fc
  .array(segment, { minLength: 1, maxLength: 3 })
  .map((parts) => `${parts.join("/")}.md`);

test("relativeDocLink round-trips through canonicalPath for POSIX paths", () => {
  fc.assert(
    fc.property(
      fc.array(segment, { minLength: 0, maxLength: 4 }),
      fc.array(segment, { minLength: 1, maxLength: 4 }),
      fc.boolean(),
      (fromParts, toParts, absolute) => {
        const prefix = absolute ? "/" : "";
        const from = prefix + fromParts.join("/");
        const to = prefix + toParts.join("/");
        const link = relativeDocLink(from, to);
        assert.equal(link.includes("\\"), false);
        assert.equal(
          canonicalPath(link, from),
          canonicalPath(to, ""),
          `from ${JSON.stringify(from)} to ${JSON.stringify(to)} gave ${JSON.stringify(link)}`,
        );
      },
    ),
    FUZZ,
  );
});

test("relativeDocLink agrees with itself when only separators differ", () => {
  fc.assert(
    fc.property(
      fc.array(segment, { maxLength: 3 }),
      fc.array(segment, { minLength: 1, maxLength: 3 }),
      (fromParts, toParts) => {
        const from = fromParts.join("/");
        const to = toParts.join("/");
        const link = relativeDocLink(from, to);
        assert.equal(link, relativeDocLink(from.replace(/\//g, "\\"), to));
        assert.equal(link, relativeDocLink(from, to.replace(/\//g, "\\")));
        assert.equal(link.includes("\\"), false);
      },
    ),
    FUZZ,
  );
});

test("sortDocPaths is a permutation, deterministic and idempotent", () => {
  fc.assert(
    fc.property(fc.array(docPath, { maxLength: 10 }), (paths) => {
      const sorted = sortDocPaths(paths);
      assert.equal(sorted.length, paths.length);
      assert.deepEqual([...sorted].sort(), [...paths].sort());
      assert.deepEqual(sortDocPaths(sorted), sorted);
      assert.deepEqual(sortDocPaths([...paths].reverse()), sorted);
    }),
    FUZZ,
  );
});

test("sortDocPaths puts a README before other docs at the same depth", () => {
  const readmeAtDepth = fc
    .array(segment, { maxLength: 2 })
    .map((dirs) => [...dirs, "README.md"].join("/"));
  fc.assert(
    fc.property(
      fc.array(docPath, { maxLength: 8 }),
      readmeAtDepth,
      (paths, readme) => {
        const sorted = sortDocPaths([readme, ...paths]);
        const depth = readme.split("/").length;
        const atDepth = sorted.filter(
          (path) => path.split("/").length === depth,
        );
        assert.ok(atDepth.length > 0);
        assert.ok(
          atDepth[0].toLowerCase().endsWith("readme.md"),
          `first at depth ${depth} was ${JSON.stringify(atDepth[0])}`,
        );
        // Every README at this depth precedes every non-README.
        const firstNonReadme = atDepth.findIndex(
          (path) => !path.toLowerCase().endsWith("readme.md"),
        );
        if (firstNonReadme !== -1) {
          assert.ok(
            atDepth
              .slice(firstNonReadme)
              .every((path) => !path.toLowerCase().endsWith("readme.md")),
          );
        }
      },
    ),
    FUZZ,
  );
});

const ALPHABET = "aAbBcC 12-_./";
const text = (maxLength) =>
  fc
    .array(fc.constantFrom(...ALPHABET.split("")), { maxLength })
    .map((chars) => chars.join(""));

const docArb = fc.record({
  path: fc
    .array(text(6).filter((part) => part.trim() !== ""), {
      minLength: 1,
      maxLength: 3,
    })
    .map((parts) => `${parts.join("/")}.md`),
  title: fc.option(text(10), { nil: undefined }),
});

const queryArb = fc
  .array(fc.constantFrom("Docs", "GUIDE", "Readme", "md", "A", "xyz", "a1"), {
    maxLength: 3,
  })
  .map((tokens) => tokens.join(" "));

test("filterDocs never adds results, preserves order, and ignores case", () => {
  fc.assert(
    fc.property(
      fc.array(docArb, { maxLength: 12 }),
      queryArb,
      (docs, query) => {
        const result = filterDocs(docs, query);
        assert.ok(result.length <= docs.length);
        let previousIndex = -1;
        for (const item of result) {
          const index = docs.indexOf(item);
          assert.ok(index > previousIndex, "result is not an ordered subset");
          previousIndex = index;
        }
        assert.deepEqual(filterDocs(docs, query.toLowerCase()), result);
        assert.deepEqual(filterDocs(docs, query.toUpperCase()), result);
        // Adding a token can only narrow the result.
        const narrower = filterDocs(docs, `${query} $%^`);
        assert.ok(narrower.length <= result.length);
        // An empty or whitespace query returns every document.
        assert.equal(filterDocs(docs, "").length, docs.length);
        assert.equal(filterDocs(docs, "   ").length, docs.length);
      },
    ),
    FUZZ,
  );
});

test("filterDocs finds a doc by every token appearing in its path or title", () => {
  fc.assert(
    fc.property(
      docPath,
      text(12),
      fc.array(fc.constantFrom("alpha", "beta", "md", "docs", "q"), {
        minLength: 1,
        maxLength: 2,
      }),
      (path, title, tokens) => {
        const doc = { path, title };
        const haystack = `${path}\n${title}`.toLowerCase();
        const matching = tokens.every((token) =>
          haystack.includes(token.toLowerCase()),
        );
        const result = filterDocs([doc], tokens.join(" "));
        assert.equal(result.length, matching ? 1 : 0);
      },
    ),
    FUZZ,
  );
});

test("isDocPath agrees with the Markdown extension set", () => {
  fc.assert(
    fc.property(
      fc.constantFrom(".md", ".markdown", ".mdown", ".mdx", ".txt", ".MD", ""),
      (extension) => {
        const path = `docs/page${extension}`;
        assert.equal(
          isDocPath(path),
          [".md", ".markdown", ".mdown", ".mdx", ".MD"].includes(extension),
        );
      },
    ),
    FUZZ,
  );
});

test("doc list helpers tolerate empty paths", () => {
  assert.deepEqual(sortDocPaths([""]), [""]);
  assert.deepEqual(relativeDocLink("", ""), ".");
});
