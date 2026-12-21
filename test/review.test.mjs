import assert from "node:assert/strict";
import test from "node:test";
import {
  addReviewComment,
  commentsForPath,
  createReviewComment,
  formatReviewReport,
  lineSelection,
  parseReviewState,
  removeReviewComment,
  reviewCounts,
  serializeReviewState,
  setReviewResolved,
} from "./.build/review.mjs";
import {
  readReviews,
  reviewStorageKey,
  writeReviews,
} from "./.build/review-store.mjs";

const FIXED_NOW = "2026-12-16T10:00:00.000Z";
const EPOCH = "1970-01-01T00:00:00.000Z";

function comment(overrides = {}) {
  return createReviewComment({
    path: "/workspace/notes/todo.md",
    line: 3,
    quote: "first line\nsecond line",
    note: "Tighten this paragraph.",
    id: "r-1",
    now: FIXED_NOW,
    ...overrides,
  });
}

test("createReviewComment requires a non-empty note", () => {
  const message = "A review comment needs a note.";
  for (const note of ["", "   ", "\n\t", undefined, 42, null]) {
    assert.throws(
      () => createReviewComment({ path: "/a.ts", line: 1, note }),
      (error) => error instanceof Error && error.message === message,
    );
  }
});

test("createReviewComment trims fields and fills defaults", () => {
  const auto = createReviewComment({
    path: "  /workspace/a.ts  ",
    line: 2,
    note: "  Fix this.  ",
  });
  assert.match(auto.id, /^r-[a-z0-9]+-[a-z0-9]+$/);
  assert.equal(auto.path, "/workspace/a.ts");
  assert.equal(auto.line, 2);
  assert.equal(auto.quote, "");
  assert.equal(auto.note, "Fix this.");
  assert.equal(auto.resolved, false);
  assert.equal("endLine" in auto, false);
  assert.equal(Number.isNaN(Date.parse(auto.createdAt)), false);

  const again = createReviewComment({ path: "/a.ts", line: 1, note: "x" });
  assert.notEqual(again.id, auto.id);

  const explicit = comment({
    id: "  custom-id  ",
    now: "  2026-01-02T03:04:05.000Z  ",
    resolved: true,
    path: "  /workspace/x.ts  ",
    note: "  Note  ",
    quote: "  quoted  ",
  });
  assert.equal(explicit.id, "custom-id");
  assert.equal(explicit.createdAt, "2026-01-02T03:04:05.000Z");
  assert.equal(explicit.resolved, true);
  assert.equal(explicit.path, "/workspace/x.ts");
  assert.equal(explicit.note, "Note");
  assert.equal(explicit.quote, "quoted");

  const blankNow = createReviewComment({
    path: "/a.ts",
    line: 1,
    note: "x",
    now: "   ",
  });
  assert.equal(Number.isNaN(Date.parse(blankNow.createdAt)), false);
  assert.notEqual(blankNow.createdAt.trim(), "");
});

test("createReviewComment clamps line values and drops invalid endLine", () => {
  for (const line of [0, -5, NaN, Infinity, -Infinity, undefined]) {
    const created = createReviewComment({ path: "/a.ts", line, note: "x" });
    assert.equal(created.line, 1);
  }
  assert.equal(
    createReviewComment({ path: "/a.ts", line: 4.9, note: "x" }).line,
    4,
  );

  assert.equal(comment({ line: 4, endLine: 4 }).endLine, 4);
  assert.equal(comment({ line: 4, endLine: 9 }).endLine, 9);
  assert.equal(comment({ line: 4, endLine: 5.8 }).endLine, 5);
  for (const endLine of [3, 0, -2, NaN, Infinity, -Infinity]) {
    const created = comment({ line: 4, endLine });
    assert.equal("endLine" in created, false);
  }
});

test("createReviewComment trims quotes, keeps lines and caps at 1000", () => {
  const kept = comment({ quote: "  line one\nline two  " });
  assert.equal(kept.quote, "line one\nline two");

  const long = comment({ quote: `  ${"x".repeat(1200)}  ` });
  assert.equal(long.quote.length, 1000);
  assert.ok(long.quote.startsWith("x"));
  assert.ok(long.quote.endsWith("…"));

  const nonString = comment({ quote: 123 });
  assert.equal(nonString.quote, "");
});

test("lineSelection tracks caret lines and empty selections", () => {
  const text = "one\ntwo\nthree";
  assert.deepEqual(lineSelection(text, 0, 0), {
    line: 1,
    endLine: 1,
    quote: "",
  });
  assert.deepEqual(lineSelection(text, 4, 4), {
    line: 2,
    endLine: 2,
    quote: "",
  });
  assert.deepEqual(lineSelection(text, text.length, text.length), {
    line: 3,
    endLine: 3,
    quote: "",
  });
  assert.deepEqual(lineSelection("", 0, 0), {
    line: 1,
    endLine: 1,
    quote: "",
  });
  assert.deepEqual(lineSelection("", NaN, Infinity), {
    line: 1,
    endLine: 1,
    quote: "",
  });
});

test("lineSelection spans lines and ignores a trailing selected newline", () => {
  const text = "alpha\nbeta\ngamma\n";
  assert.deepEqual(lineSelection(text, 6, 16), {
    line: 2,
    endLine: 3,
    quote: "beta\ngamma",
  });
  // Ending right after the final newline of "beta" still ends on line 2.
  assert.deepEqual(lineSelection(text, 6, 17), {
    line: 2,
    endLine: 3,
    quote: "beta\ngamma",
  });
  assert.deepEqual(lineSelection(text, 6, 11), {
    line: 2,
    endLine: 2,
    quote: "beta",
  });
  assert.deepEqual(lineSelection(text, 0, 6), {
    line: 1,
    endLine: 1,
    quote: "alpha",
  });
  // A selection containing only a newline belongs to the line it closes.
  assert.deepEqual(lineSelection(text, 5, 6), {
    line: 1,
    endLine: 1,
    quote: "",
  });
  assert.deepEqual(lineSelection(text, 10, 11), {
    line: 2,
    endLine: 2,
    quote: "",
  });
  // A caret at the start of line 3 sits after both newlines.
  assert.deepEqual(lineSelection(text, 11, 11), {
    line: 3,
    endLine: 3,
    quote: "",
  });
});

test("lineSelection clamps, swaps and survives odd offsets", () => {
  const text = "alpha\nbeta\ngamma\n";
  assert.deepEqual(lineSelection(text, 16, 6), {
    line: 2,
    endLine: 3,
    quote: "beta\ngamma",
  });
  assert.deepEqual(lineSelection(text, -50, 999), {
    line: 1,
    endLine: 3,
    quote: "alpha\nbeta\ngamma",
  });
  assert.deepEqual(lineSelection(text, NaN, Infinity), {
    line: 1,
    endLine: 3,
    quote: "alpha\nbeta\ngamma",
  });
  assert.deepEqual(lineSelection(text, -Infinity, NaN), {
    line: 1,
    endLine: 1,
    quote: "",
  });
  assert.deepEqual(lineSelection("abc\ndef", 2.9, 5.9), {
    line: 1,
    endLine: 2,
    quote: "c\nd",
  });
});

test("lineSelection trims and caps quotes at 500", () => {
  assert.deepEqual(lineSelection("  a\n b  ", 0, 8), {
    line: 1,
    endLine: 2,
    quote: "a\n b",
  });
  const long = "y".repeat(600);
  const result = lineSelection(long, 0, long.length);
  assert.equal(result.quote.length, 500);
  assert.ok(result.quote.endsWith("…"));
  assert.equal(result.line, 1);
  assert.equal(result.endLine, 1);
});

test("parseReviewState ignores corrupt input and invalid entries", () => {
  const junk = [
    null,
    undefined,
    "",
    "   ",
    "not json",
    "{}",
    "42",
    '"text"',
    "null",
    '{"version":1}',
    '{"version":1,"comments":"nope"}',
  ];
  for (const raw of junk) assert.deepEqual(parseReviewState(raw), []);

  const raw = JSON.stringify([
    null,
    7,
    "x",
    [],
    { id: "", path: "/a", line: 1, note: "x" },
    { id: "r-1", path: "   ", line: 1, note: "x" },
    { id: "r-2", path: "/a", line: 0, note: "x" },
    { id: "r-3", path: "/a", line: -1, note: "x" },
    { id: "r-4", path: "/a", line: "2", note: "x" },
    { id: "r-5", path: "/a", line: 1, note: "   " },
    { id: "r-6", path: "/a", line: 1 },
    {
      id: "  r-7  ",
      path: "  /a/b.ts  ",
      line: 2.9,
      endLine: 5.8,
      quote: "  hi\nthere  ",
      note: "  keep  ",
      createdAt: " 2026-01-01T00:00:00.000Z ",
      resolved: true,
    },
    {
      id: "r-8",
      path: "/a/b.ts",
      line: 1,
      endLine: 0,
      note: "lower end",
      resolved: "yes",
    },
  ]);
  const parsed = parseReviewState(raw);
  assert.deepEqual(parsed, [
    {
      id: "r-7",
      path: "/a/b.ts",
      line: 2,
      endLine: 5,
      quote: "hi\nthere",
      note: "keep",
      createdAt: "2026-01-01T00:00:00.000Z",
      resolved: true,
    },
    {
      id: "r-8",
      path: "/a/b.ts",
      line: 1,
      quote: "",
      note: "lower end",
      createdAt: EPOCH,
      resolved: false,
    },
  ]);
  assert.equal("endLine" in parsed[1], false);
});

test("parseReviewState accepts both state envelopes and preserves order", () => {
  const entries = [
    {
      id: "r-late",
      path: "/x.md",
      line: 9,
      quote: "q",
      note: "later",
      createdAt: "2026-01-01T00:00:00.000Z",
      resolved: false,
    },
    {
      id: "r-early",
      path: "/x.md",
      line: 2,
      quote: "",
      note: "earlier",
      createdAt: "2026-01-01T00:00:00.000Z",
      resolved: true,
    },
  ];
  const fromArray = parseReviewState(JSON.stringify(entries));
  const fromObject = parseReviewState(
    JSON.stringify({ version: 1, comments: entries }),
  );
  assert.deepEqual(fromArray.map((item) => item.id), ["r-late", "r-early"]);
  assert.deepEqual(fromObject, fromArray);

  const longQuote = parseReviewState(
    JSON.stringify([
      {
        id: "r-long",
        path: "/x.md",
        line: 1,
        note: "n",
        quote: "z".repeat(1200),
      },
    ]),
  )[0];
  assert.equal(longQuote.quote.length, 1000);
  assert.ok(longQuote.quote.endsWith("…"));
});

test("serializeReviewState writes deterministic versioned JSON", () => {
  const withEnd = comment({ id: "r-1", endLine: 5 });
  assert.equal(
    serializeReviewState([withEnd]),
    '{"version":1,"comments":[{"id":"r-1","path":"/workspace/notes/todo.md","line":3,"endLine":5,"quote":"first line\\nsecond line","note":"Tighten this paragraph.","createdAt":"2026-12-16T10:00:00.000Z","resolved":false}]}',
  );

  const withoutEnd = JSON.parse(serializeReviewState([comment()]));
  assert.equal(withoutEnd.version, 1);
  assert.equal("endLine" in withoutEnd.comments[0], false);

  const raw = JSON.parse(
    serializeReviewState([
      {
        id: " r-9 ",
        path: " /p.ts ",
        line: 0,
        endLine: 0,
        quote: "  q  ",
        note: "  n  ",
        createdAt: "   ",
        resolved: 1,
      },
    ]),
  );
  assert.deepEqual(raw.comments[0], {
    id: "r-9",
    path: "/p.ts",
    line: 1,
    quote: "q",
    note: "n",
    createdAt: EPOCH,
    resolved: false,
  });

  const ordered = [comment({ id: "r-5", line: 5 }), comment({ id: "r-2", line: 2 })];
  assert.deepEqual(
    JSON.parse(serializeReviewState(ordered)).comments.map((item) => item.id),
    ["r-5", "r-2"],
  );
});

test("serializeReviewState round-trips through parseReviewState", () => {
  const list = [
    comment({ id: "r-b", path: "/workspace/b.ts", line: 4, endLine: 6 }),
    comment({ id: "r-a", path: "/workspace/a.ts", line: 1, quote: "", resolved: true }),
  ];
  assert.deepEqual(parseReviewState(serializeReviewState(list)), list);
});

test("commentsForPath matches normalized separators and sorts stably", () => {
  const list = [
    comment({
      id: "b",
      path: "C:\\Work\\a.ts",
      line: 10,
      now: "2026-01-01T00:00:02.000Z",
    }),
    comment({
      id: "a",
      path: "C:/Work/a.ts",
      line: 2,
      now: "2026-01-01T00:00:03.000Z",
    }),
    comment({
      id: "c",
      path: "C:/Work/a.ts",
      line: 2,
      now: "2026-01-01T00:00:01.000Z",
    }),
    comment({
      id: "d",
      path: "C:/Work/a.ts",
      line: 2,
      now: "2026-01-01T00:00:01.000Z",
    }),
    comment({ id: "e", path: "C:/Work/b.ts", line: 1 }),
  ];
  const original = list.map((item) => item.id);

  assert.deepEqual(
    commentsForPath(list, "C:/Work/a.ts").map((item) => item.id),
    ["c", "d", "a", "b"],
  );
  assert.deepEqual(
    commentsForPath(list, "C:\\Work\\a.ts").map((item) => item.id),
    ["c", "d", "a", "b"],
  );
  assert.deepEqual(commentsForPath(list, "C:/Work/A.ts"), []);
  assert.deepEqual(commentsForPath(list, "C:/Work/a.ts "), []);
  assert.deepEqual(list.map((item) => item.id), original);
});

test("addReviewComment returns a sorted copy and appends", () => {
  const first = comment({
    id: "b",
    path: "/b.md",
    line: 2,
    now: "2026-01-01T00:00:01.000Z",
  });
  const second = comment({ id: "a2", path: "/a.md", line: 4 });
  const third = comment({
    id: "a1",
    path: "/a.md",
    line: 4,
    now: "2026-01-01T00:00:00.000Z",
  });

  const empty = [];
  const one = addReviewComment(empty, first);
  assert.notEqual(one, empty);
  assert.deepEqual(empty, []);
  assert.deepEqual(one, [first]);

  const two = addReviewComment(one, second);
  const snapshot = [...two];
  const three = addReviewComment(two, third);
  assert.deepEqual(two, snapshot);
  assert.notEqual(three, two);
  assert.deepEqual(
    three.map((item) => item.id),
    ["a1", "a2", "b"],
  );
});

test("setReviewResolved and removeReviewComment are immutable", () => {
  const list = [
    comment({ id: "r-1", path: "/a.md", line: 2, endLine: 5 }),
    comment({ id: "r-2", path: "/a.md", line: 5 }),
  ];
  const snapshot = list.map((item) => ({ ...item }));

  const resolved = setReviewResolved(list, "r-2", true);
  assert.notEqual(resolved, list);
  assert.equal(resolved.length, 2);
  assert.equal(resolved[1].resolved, true);
  assert.equal(resolved[1].id, "r-2");
  assert.equal("endLine" in resolved[1], false);
  assert.deepEqual(list, snapshot);

  const keptEnd = setReviewResolved(list, "r-1", true);
  assert.equal(keptEnd[0].resolved, true);
  assert.equal(keptEnd[0].endLine, 5);

  const unresolved = setReviewResolved(resolved, "r-2", false);
  assert.equal(unresolved[1].resolved, false);
  assert.equal(resolved[1].resolved, true);

  const unknownSet = setReviewResolved(list, "missing", true);
  assert.notEqual(unknownSet, list);
  assert.deepEqual(unknownSet, list);

  const removed = removeReviewComment(list, "r-1");
  assert.notEqual(removed, list);
  assert.deepEqual(removed.map((item) => item.id), ["r-2"]);
  assert.deepEqual(list, snapshot);

  const unknownRemove = removeReviewComment(list, "missing");
  assert.notEqual(unknownRemove, list);
  assert.deepEqual(unknownRemove, list);
});

test("reviewCounts counts open, resolved and total", () => {
  assert.deepEqual(reviewCounts([]), { open: 0, resolved: 0, total: 0 });
  const list = [
    comment({ id: "1" }),
    comment({ id: "2", resolved: true }),
    comment({ id: "3" }),
    comment({ id: "4", resolved: true }),
  ];
  assert.deepEqual(reviewCounts(list), { open: 2, resolved: 2, total: 4 });
});

function reportComments() {
  return [
    comment({
      id: "r-open-1",
      path: "/workspace/src/a.ts",
      line: 2,
      endLine: 4,
      quote: "const x = 1;\nconst y = 2;",
      note: "Rename x.",
      now: "2026-01-01T00:00:01.000Z",
    }),
    comment({
      id: "r-open-2",
      path: "/workspace/src/b.ts",
      line: 7,
      quote: "",
      note: "Add a guard.",
      now: "2026-01-01T00:00:02.000Z",
    }),
    comment({
      id: "r-done-1",
      path: "/workspace/src/a.ts",
      line: 9,
      quote: "old()",
      note: "Already fixed.",
      now: "2026-01-01T00:00:03.000Z",
      resolved: true,
    }),
  ];
}

test("formatReviewReport renders open comments by default", () => {
  const report = formatReviewReport(reportComments(), {
    root: "/workspace",
    activePath: "/workspace/src/a.ts",
    generatedAt: "2026-12-16T12:00:00.000Z",
  });
  assert.ok(report.startsWith("# Review notes\n"));
  assert.ok(report.includes("Generated: 2026-12-16T12:00:00.000Z"));
  assert.ok(report.includes("Workspace root: /workspace"));
  assert.ok(report.includes("Summary: 2 open · 1 resolved"));
  assert.ok(report.includes("Showing open comments only (1 resolved hidden)."));
  assert.ok(report.includes("Active file: src/a.ts"));
  assert.ok(report.includes("## src/a.ts"));
  assert.ok(report.includes("## src/b.ts"));
  assert.ok(report.includes("Path: /workspace/src/a.ts"));
  assert.ok(report.includes("Path: /workspace/src/b.ts"));
  assert.equal(report.split("Active file (open in the editor).").length - 1, 1);
  assert.ok(report.indexOf("## src/a.ts") < report.indexOf("## src/b.ts"));
  assert.ok(report.includes("### src/a.ts:2"));
  assert.ok(report.includes("Lines: 2-4"));
  assert.ok(report.includes("### src/b.ts:7"));
  assert.ok(report.includes("- [ ] Open"));
  assert.ok(!report.includes("- [x]"));
  assert.ok(report.includes("> const x = 1;\n> const y = 2;"));
  assert.ok(report.includes("Rename x."));
  assert.ok(report.includes("Comment id: r-open-1"));
  assert.ok(report.includes("Add a guard."));
  assert.ok(report.includes("Comment id: r-open-2"));
  assert.ok(!report.includes("r-done-1"));
  assert.ok(!report.includes("Already fixed."));
  assert.ok(!report.includes("### src/a.ts:9"));
});

test("formatReviewReport includes resolved comments when asked", () => {
  const report = formatReviewReport(reportComments(), {
    root: "/workspace",
    generatedAt: "2026-12-16T12:00:00.000Z",
    includeResolved: true,
  });
  assert.ok(report.includes("Summary: 2 open · 1 resolved"));
  assert.ok(report.includes("Including resolved comments."));
  assert.ok(!report.includes("Showing open comments only"));
  assert.ok(!report.includes("Active file:"));
  assert.ok(report.includes("- [x] Resolved"));
  assert.ok(report.includes("### src/a.ts:9"));
  assert.ok(report.includes("Comment id: r-done-1"));
  assert.ok(report.includes("Already fixed."));
  assert.ok(report.includes("> old()"));
  assert.ok(report.indexOf("### src/a.ts:2") < report.indexOf("### src/a.ts:9"));
});

test("formatReviewReport is deterministic and sorts inside each file", () => {
  const reversed = reportComments().reverse();
  const options = {
    root: "/workspace/",
    generatedAt: "2026-12-16T12:00:00.000Z",
    includeResolved: true,
  };
  const first = formatReviewReport(reportComments(), options);
  const second = formatReviewReport(reversed, options);
  assert.equal(first, second);
  assert.ok(first.includes("### src/a.ts:2"));
  assert.ok(first.indexOf("### src/a.ts:2") < first.indexOf("### src/a.ts:9"));
});

test("formatReviewReport handles empty and resolved-only sets", () => {
  const empty = formatReviewReport([], {
    root: "/workspace",
    generatedAt: FIXED_NOW,
  });
  assert.ok(empty.startsWith("# Review notes\n"));
  assert.ok(empty.includes("Summary: 0 open · 0 resolved"));
  assert.ok(empty.includes("No open review comments."));

  const resolvedOnly = formatReviewReport([reportComments()[2]], {
    root: "/workspace",
    generatedAt: FIXED_NOW,
  });
  assert.ok(resolvedOnly.includes("Summary: 0 open · 1 resolved"));
  assert.ok(
    resolvedOnly.includes("Showing open comments only (1 resolved hidden)."),
  );
  assert.ok(resolvedOnly.includes("No open review comments."));
  assert.ok(!resolvedOnly.includes("r-done-1"));

  const emptyIncluding = formatReviewReport([], {
    root: "/workspace",
    generatedAt: FIXED_NOW,
    includeResolved: true,
  });
  assert.ok(emptyIncluding.includes("Including resolved comments."));
  assert.ok(emptyIncluding.includes("No open review comments."));
});

test("formatReviewReport normalizes Windows paths and paths outside root", () => {
  const win = [
    comment({
      id: "r-win",
      path: "C:\\Work\\Docs\\guide.md",
      line: 1,
      note: "Check.",
      quote: "",
    }),
    comment({
      id: "r-out",
      path: "/elsewhere/other.md",
      line: 2,
      note: "Outside.",
      quote: "",
    }),
  ];
  const winReport = formatReviewReport(win, {
    root: "C:\\Work\\",
    generatedAt: FIXED_NOW,
  });
  assert.ok(winReport.includes("## Docs/guide.md"));
  assert.ok(winReport.includes("Path: C:/Work/Docs/guide.md"));
  assert.ok(winReport.includes("### Docs/guide.md:1"));

  const outside = formatReviewReport([win[1]], {
    root: "/workspace",
    generatedAt: FIXED_NOW,
  });
  assert.ok(outside.includes("## /elsewhere/other.md"));
  assert.ok(outside.includes("Path: /elsewhere/other.md"));

  const atRoot = formatReviewReport(
    [comment({ id: "r-root", path: "/top.md", line: 1, note: "Top." })],
    { root: "/", generatedAt: FIXED_NOW },
  );
  assert.ok(atRoot.includes("## top.md"));
  assert.ok(atRoot.includes("Path: /top.md"));

  const activeWin = formatReviewReport(win, {
    root: "C:\\Work\\",
    activePath: "C:\\Work\\Docs\\guide.md",
    generatedAt: FIXED_NOW,
  });
  assert.ok(activeWin.includes("Active file: Docs/guide.md"));
  assert.ok(activeWin.includes("Active file (open in the editor)."));
});

test("formatReviewReport never throws on malformed data", () => {
  assert.doesNotThrow(() =>
    formatReviewReport([null, 4, { note: "bare" }], {
      root: "/workspace",
      generatedAt: FIXED_NOW,
    }),
  );
  assert.doesNotThrow(() => formatReviewReport(null, null));
  const bare = formatReviewReport([null, 4, { note: "bare" }], {
    root: "/workspace",
    generatedAt: FIXED_NOW,
  });
  assert.ok(bare.startsWith("# Review notes\n"));
  assert.ok(bare.includes("bare"));
  const fallback = formatReviewReport(null, null);
  assert.ok(fallback.startsWith("# Review notes\n"));
  assert.ok(fallback.includes("No open review comments."));
});

function withFakeStorage(value, run) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    writable: true,
    value,
  });
  try {
    return run();
  } finally {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
  }
}

function memoryStorage() {
  const entries = new Map();
  return {
    entries,
    getItem(key) {
      return entries.has(key) ? entries.get(key) : null;
    },
    setItem(key, value) {
      entries.set(key, String(value));
    },
  };
}

test("reviewStorageKey normalizes roots", () => {
  assert.equal(reviewStorageKey(""), "file-editor:reviews:");
  assert.equal(reviewStorageKey("/Users/me/notes/"), "file-editor:reviews:/Users/me/notes");
  assert.equal(reviewStorageKey("C:\\Work\\App\\"), "file-editor:reviews:C:/Work/App");
  assert.equal(reviewStorageKey("/"), "file-editor:reviews:/");
  assert.equal(
    reviewStorageKey("  /Users/me/notes  "),
    "file-editor:reviews:/Users/me/notes",
  );
});

test("readReviews and writeReviews round-trip per root", () => {
  const storage = memoryStorage();
  withFakeStorage(storage, () => {
    const items = [
      comment({ id: "r-1" }),
      comment({ id: "r-2", line: 8, path: "/workspace/other.md" }),
    ];
    assert.deepEqual(readReviews("/workspace"), []);
    assert.equal(writeReviews("/workspace", items), true);
    assert.deepEqual(readReviews("/workspace"), items);
    assert.deepEqual(readReviews("/workspace/"), items);
    assert.deepEqual(readReviews("/elsewhere"), []);

    const stored = storage.entries.get(reviewStorageKey("/workspace"));
    assert.equal(JSON.parse(stored).version, 1);
    assert.deepEqual(parseReviewState(stored), items);

    assert.equal(writeReviews("", []), true);
    assert.deepEqual(readReviews(""), []);
    assert.notEqual(reviewStorageKey(""), reviewStorageKey("/workspace"));
  });
});

test("readReviews returns [] for corrupt stored data", () => {
  withFakeStorage(
    {
      getItem: () => "{not json",
      setItem: () => {},
    },
    () => {
      assert.deepEqual(readReviews("/workspace"), []);
    },
  );
  withFakeStorage(
    memoryStorage(),
    () => {
      globalThis.localStorage.setItem(reviewStorageKey("/workspace"), "junk");
      assert.deepEqual(readReviews("/workspace"), []);
    },
  );
});

test("unavailable storage reads [] and writes false", () => {
  for (const fake of [undefined, null, {}, { getItem: "nope", setItem: 5 }]) {
    withFakeStorage(fake, () => {
      assert.deepEqual(readReviews("/workspace"), []);
      assert.equal(writeReviews("/workspace", [comment()]), false);
    });
  }
});

test("throwing storage is caught on read and write", () => {
  withFakeStorage(
    {
      getItem() {
        throw new Error("blocked");
      },
      setItem() {
        throw new Error("quota exceeded");
      },
    },
    () => {
      assert.deepEqual(readReviews("/workspace"), []);
      assert.equal(writeReviews("/workspace", [comment()]), false);
    },
  );

  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() {
      throw new Error("SecurityError");
    },
  });
  try {
    assert.deepEqual(readReviews("/workspace"), []);
    assert.equal(writeReviews("/workspace", []), false);
  } finally {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
  }
});
