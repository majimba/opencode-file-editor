import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import {
  addReviewComment,
  createReviewComment,
  formatReviewReport,
  lineSelection,
  parseReviewState,
  removeReviewComment,
  reviewCounts,
  serializeReviewState,
  setReviewResolved,
} from "./.build/review.mjs";
import { FUZZ } from "./fixtures/fuzz.mjs";

const ALNUM = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

function token(alphabet, minLength, maxLength) {
  return fc
    .array(fc.constantFrom(...alphabet), { minLength, maxLength })
    .map((chars) => chars.join(""));
}

const suffixArb = token(`${ALNUM}_-`, 1, 16);
const pathArb = fc.oneof(
  token("/abcdefghijklmnopqrstuvwxyz/._-", 1, 40).map(
    (tail) => `/workspace/${tail}`,
  ),
  token("abcdefghijklmnopqrstuvwxyz./_-", 1, 30),
);
const noteArb = fc
  .string({ maxLength: 80 })
  .map((value) => value.trim() || "note");
const lineArb = fc.integer({ min: 1, max: 500 });
const endLineArb = fc
  .integer({ min: 0, max: 520 })
  .map((value) => (value === 0 ? undefined : value));
const createdAtArb = fc
  .integer({ min: 0, max: 4102444800000 })
  .map((ms) => new Date(ms).toISOString());

const rawCommentArb = fc.record({
  suffix: suffixArb,
  path: pathArb,
  line: lineArb,
  endLine: endLineArb,
  quote: fc.string({ maxLength: 120 }),
  note: noteArb,
  createdAt: createdAtArb,
  resolved: fc.boolean(),
});

function makeComment(raw, index) {
  return createReviewComment({
    id: `r-${index}-${raw.suffix}`,
    path: raw.path,
    line: raw.line,
    endLine: raw.endLine,
    quote: raw.quote,
    note: raw.note,
    now: raw.createdAt,
    resolved: raw.resolved,
  });
}

// Index prefixes keep ids unique within a generated list.
const validCommentsArb = fc
  .array(rawCommentArb, { maxLength: 8 })
  .map((items) => items.map((raw, index) => makeComment(raw, index)));

const offsetArb = fc.oneof(
  fc.integer({ min: -30, max: 150 }),
  fc.constant(NaN),
  fc.constant(Infinity),
  fc.constant(-Infinity),
  fc.constant(2.5),
  fc.constant(-0.5),
);

function compareComments(a, b) {
  const pa = a.path.replace(/\\/g, "/");
  const pb = b.path.replace(/\\/g, "/");
  if (pa !== pb) return pa < pb ? -1 : 1;
  if (a.line !== b.line) return a.line - b.line;
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  if (a.id !== b.id) return a.id < b.id ? -1 : 1;
  return 0;
}

function idsInReport(report) {
  const ids = new Set();
  for (const line of report.split("\n")) {
    if (line.startsWith("Comment id: ")) {
      ids.add(line.slice("Comment id: ".length));
    }
  }
  return ids;
}

test("parseReviewState(serializeReviewState) round-trips normalized comments", () => {
  fc.assert(
    fc.property(validCommentsArb, (comments) => {
      const raw = serializeReviewState(comments);
      const parsed = parseReviewState(raw);
      assert.deepEqual(parsed, comments);
      assert.equal(serializeReviewState(parsed), raw);
    }),
    FUZZ,
  );
});

test("parseReviewState never throws on arbitrary text", () => {
  fc.assert(
    fc.property(fc.string({ maxLength: 120 }), (raw) => {
      assert.ok(Array.isArray(parseReviewState(raw)));
    }),
    FUZZ,
  );
});

test("lineSelection keeps line numbers ordered and within the text", () => {
  fc.assert(
    fc.property(
      fc.string({ maxLength: 120 }),
      offsetArb,
      offsetArb,
      (text, start, end) => {
        const result = lineSelection(text, start, end);
        const lineCount = text.split("\n").length;
        assert.ok(Number.isInteger(result.line));
        assert.ok(Number.isInteger(result.endLine));
        assert.ok(result.line >= 1, `line ${result.line} < 1`);
        assert.ok(
          result.line <= result.endLine,
          `line ${result.line} > endLine ${result.endLine}`,
        );
        assert.ok(
          result.endLine <= lineCount,
          `endLine ${result.endLine} > lineCount ${lineCount}`,
        );
        assert.equal(typeof result.quote, "string");
        assert.ok(result.quote.length <= 500);
        assert.equal(result.quote, result.quote.trim());
        if (start === end) {
          assert.equal(result.line, result.endLine);
          assert.equal(result.quote, "");
        }
      },
    ),
    FUZZ,
  );
});

test("addReviewComment never loses a valid comment and stays sorted", () => {
  fc.assert(
    fc.property(validCommentsArb, rawCommentArb, (comments, raw) => {
      const extra = makeComment(raw, comments.length);
      const snapshot = JSON.stringify(comments);
      const next = addReviewComment(comments, extra);

      assert.equal(JSON.stringify(comments), snapshot);
      assert.notEqual(next, comments);
      assert.equal(next.length, comments.length + 1);
      for (const comment of comments) {
        assert.ok(
          next.some((item) => JSON.stringify(item) === JSON.stringify(comment)),
          `lost comment ${comment.id}`,
        );
      }
      assert.ok(
        next.some((item) => JSON.stringify(item) === JSON.stringify(extra)),
        "lost the added comment",
      );
      for (let index = 1; index < next.length; index += 1) {
        const previous = next[index - 1];
        const current = next[index];
        assert.ok(
          compareComments(previous, current) <= 0,
          `${previous.id} sorted after ${current.id}`,
        );
      }
    }),
    FUZZ,
  );
});

test("setReviewResolved and removeReviewComment never mutate the input", () => {
  fc.assert(
    fc.property(
      validCommentsArb,
      fc.boolean(),
      (comments, pickReal) => {
        const snapshot = JSON.stringify(comments);
        const targetId =
          pickReal && comments.length > 0 ? comments[0].id : "missing-id";
        const toggled = setReviewResolved(comments, targetId, true);
        const removed = removeReviewComment(comments, targetId);

        assert.equal(JSON.stringify(comments), snapshot);
        assert.notEqual(toggled, comments);
        assert.notEqual(removed, comments);
        assert.equal(toggled.length, comments.length);

        if (pickReal && comments.length > 0) {
          assert.equal(toggled[0].resolved, true);
          assert.deepEqual(removed, comments.slice(1));
          for (let index = 1; index < comments.length; index += 1) {
            assert.deepEqual(toggled[index], comments[index]);
          }
        } else {
          assert.deepEqual(toggled, comments);
          assert.deepEqual(removed, comments);
        }
      },
    ),
    FUZZ,
  );
});

test("reviewCounts always sums to the list length", () => {
  fc.assert(
    fc.property(validCommentsArb, (comments) => {
      const counts = reviewCounts(comments);
      assert.equal(counts.total, comments.length);
      assert.equal(counts.open + counts.resolved, comments.length);
      assert.equal(
        counts.resolved,
        comments.filter((item) => item.resolved).length,
      );
      assert.equal(
        counts.open,
        comments.filter((item) => !item.resolved).length,
      );
    }),
    FUZZ,
  );
});

test("the report names every open comment and hides resolved ones by default", () => {
  fc.assert(
    fc.property(
      validCommentsArb,
      fc.constantFrom("/workspace", "/workspace/", ""),
      (comments, root) => {
        const report = formatReviewReport(comments, {
          root,
          generatedAt: "2026-12-16T12:00:00.000Z",
        });
        assert.ok(report.startsWith("# Review notes"));
        const ids = idsInReport(report);
        for (const comment of comments) {
          const path = comment.path.replace(/\\/g, "/");
          if (comment.resolved) {
            assert.ok(!ids.has(comment.id), `resolved id ${comment.id} shown`);
            continue;
          }
          assert.ok(report.includes(path), `missing path ${path}`);
          assert.ok(report.includes(comment.note), `missing note ${comment.note}`);
          assert.ok(ids.has(comment.id), `missing id ${comment.id}`);
        }
      },
    ),
    FUZZ,
  );
});

test("including resolved comments lists every comment id", () => {
  fc.assert(
    fc.property(validCommentsArb, (comments) => {
      const report = formatReviewReport(comments, {
        root: "/workspace",
        generatedAt: "2026-12-16T12:00:00.000Z",
        includeResolved: true,
      });
      assert.ok(report.startsWith("# Review notes"));
      assert.ok(report.includes("Including resolved comments."));
      const ids = idsInReport(report);
      for (const comment of comments) {
        assert.ok(ids.has(comment.id), `missing id ${comment.id}`);
      }
    }),
    FUZZ,
  );
});
