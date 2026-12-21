import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { FS_CODES } from "./.build/codes.mjs";
import { BASES, RELATIVES } from "./fixtures/paths.mjs";

const sourceFiles = readdirSync("src")
  .filter((name) => /\.(ts|tsx)$/.test(name))
  .sort();
const sources = Object.fromEntries(
  sourceFiles.map((name) => [name, readFileSync(`src/${name}`, "utf8")]),
);
const allSource = sourceFiles.map((name) => sources[name]).join("\n");

// Modules the window half imports directly. They must stay pure: the browser
// bundle swaps Node builtins for an inert stub, so one `node:path` call turns
// into the literal string "[inert module node:path]" at runtime.
const RENDERER_MODULES = [
  "codes",
  "diff",
  "edit",
  "find",
  "highlight",
  "paths",
  "links",
  "tabs",
  "report",
  "status",
  "view",
  "recent",
  "browse",
  "tree",
  "reveal",
  "markdown",
  "docs",
  "brand",
  "export",
  "review",
  "review-store",
  "enter-submit",
  "host-files",
  "state",
];

test("renderer modules never import Node builtins", () => {
  for (const name of RENDERER_MODULES) {
    const text = readFileSync(`src/${name}.ts`, "utf8");
    const imports = [...text.matchAll(/from\s+"([^"]+)"/g)].map(
      (match) => match[1],
    );
    for (const specifier of imports) {
      assert.ok(
        !specifier.startsWith("node:") && !specifier.startsWith("fs"),
        `src/${name}.ts imports "${specifier}". Window code cannot call Node APIs; ` +
          "keep them in src/fs-core.ts and call them through the Ipc contract.",
      );
    }
  }
});

test("every source file stays under the 1000-line cap", () => {
  const files = [...sourceFiles, "../index.ts"];
  for (const name of files) {
    const text = readFileSync(name.startsWith("../") ? "index.ts" : `src/${name}`, "utf8");
    const lines = text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
    assert.ok(
      lines <= 1000,
      `src/${name} has ${lines} lines; split it by responsibility instead of raising the cap.`,
    );
  }
});

test("every layout.open selects a real tab instead of the preview slot", () => {
  // The default `open` reuses the preview slot, which the app's own file viewer
  // owns, so our tab gets replaced by it.
  const opens = allSource.match(/ctx\.layout\.open\(/g)?.length ?? 0;
  const selects = allSource.match(/tab: "select"/g)?.length ?? 0;
  assert.ok(opens > 0, "expected at least one layout.open call");
  assert.equal(
    selects,
    opens,
    `${opens} layout.open calls but ${selects} with { tab: "select" }: a tab opened ` +
      "without it will be replaced by the built-in file viewer.",
  );
});

test("the panel asks for width with `wide`, not an invented prop", () => {
  assert.match(allSource, /wide: true/);
  assert.doesNotMatch(allSource, /^\s*width: \d+,/m);
});

test("the line-number gutter keeps newlines", () => {
  // The numbers are one string with "\n"; without this the browser collapses
  // them into a single row.
  assert.match(sources["source-view.tsx"], /"white-space": "pre"/);
});

test("every element ref signal is actually attached", () => {
  // A declared-but-unattached ref is a silent no-op: the measuring box existed
  // as a signal but was never rendered, so wrapping was never measured.
  let refs = 0;
  for (const name of sourceFiles.filter((file) => file.endsWith(".tsx"))) {
    const text = sources[name];
    const found = [
      ...text.matchAll(/const \[(\w+), (set\w+)\] = createSignal<HTML/g),
    ];
    for (const [, signal, setter] of found) {
      refs += 1;
      assert.ok(
        text.includes(`ref={${setter}}`),
        `src/${name}: \`${signal}\` is declared but \`ref={${setter}}\` is missing, so it is always undefined.`,
      );
    }
  }
  assert.ok(refs > 0, "expected at least one element ref signal");
});

test("the wrap measurement box mirrors the textarea metrics", () => {
  assert.match(sources["source-view.tsx"], /"white-space": "pre-wrap"/);
  assert.match(sources["source-view.tsx"], /"overflow-wrap": "break-word"/);
});

test("the + menu shows the panel instead of toggling the region closed", () => {
  // The + menu renders inside the side region, so `side.toggle` from its item
  // closed the pane the click came from: one click, panel gone. Only the
  // keybind is allowed to close the panel it already shows.
  const text = sources["gui.tsx"];
  const start = text.indexOf("ctx.add(MenuItem");
  const end = text.indexOf("ctx.add(Command");
  assert.ok(start > -1 && end > start, "expected MenuItem then Command");
  const menuItem = text.slice(start, end);
  assert.ok(
    !menuItem.includes("side.toggle"),
    "the + menu item must select a tab, not toggle the side region",
  );
});

test("the contract id carries a version suffix", () => {
  assert.match(sources["contract.ts"], /id: "file-editor\.fs\.v\d+"/);
});

test("fs-core names its failures instead of throwing bare errors", () => {
  // The window only receives an error's message across Ipc, so the code has to
  // be in the message. A bare `throw new Error("TOO_LARGE")` still works by
  // accident until something else in the message mentions the word.
  const fsCore = sources["fs-core.ts"];
  assert.equal(
    /new Error\(/.test(fsCore),
    false,
    "src/fs-core.ts throws a bare Error; use FsError so the window can read the code",
  );

  const thrown = [...fsCore.matchAll(/new FsError\("([A-Z_]+)"\)/g)].map(
    (match) => match[1],
  );
  assert.ok(thrown.length > 0, "no FsError found — this guard has gone stale");
  for (const code of thrown)
    assert.ok(
      FS_CODES.includes(code),
      `src/fs-core.ts throws ${code}, which src/codes.ts does not declare`,
    );
});

test("the shared path fixtures cover both path families", () => {
  // 0.2.1 shipped a POSIX-only bug because every base in the suite was "C:/…".
  // Keeping both families in the fixture is what makes the matrix meaningful.
  assert.ok(
    BASES.some((entry) => entry.base.startsWith("/")),
    "test/fixtures/paths.mjs has no POSIX base",
  );
  assert.ok(
    BASES.some((entry) => /^[A-Za-z]:/.test(entry.base)),
    "test/fixtures/paths.mjs has no Windows base",
  );
  assert.ok(
    BASES.some((entry) => /^[A-Za-z]:\\/.test(entry.base)),
    "test/fixtures/paths.mjs has no backslash base",
  );
  assert.ok(RELATIVES.length >= 5, "expected the relative forms to stay covered");
});

test("path tests take their bases from the fixture, not a literal", () => {
  // The literal this replaced: a base set to "C:\\Users\\JIAYUAN\\…". One machine's
  // layout became the only layout the suite ever exercised.
  const files = readdirSync("test").filter((name) => name.endsWith(".test.mjs"));
  for (const name of files) {
    const text = readFileSync(`test/${name}`, "utf8");
    const literal = /const\s+base\s*=\s*["'`](?:[A-Za-z]:[\\/]|\/)/.exec(text);
    assert.equal(
      literal?.[0],
      undefined,
      `test/${name} hardcodes a base (${literal?.[0]}). Add it to ` +
        "test/fixtures/paths.mjs and loop over BASES instead, so every path " +
        "family is exercised.",
    );
  }
});
