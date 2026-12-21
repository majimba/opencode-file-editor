# AGENTS.md

`opencode-file-editor-plus` (fork of `opencode-file-editor`) is an OpenCode
Desktop GUI plugin: a macOS-tested file editor panel with tabs, autosave,
external-change protection, Markdown preview with resolved relative/wiki links,
docs navigation, brand preview, review notes, HTML export, and a folder browser.
It is distributed from GitHub, not npm; the upstream package owns the npm name.
The public plugin id remains `file-editor`.

**Before claiming anything works**, load the repo skill
`.opencode/skills/verify-before-claiming/SKILL.md` (`@verify-before-claiming`).
It lists the command that proves each kind of claim, the traps that already
shipped bugs, and what to say when a check cannot be run.

The plugin id is `file-editor`, declared in `src/index.ts`. Changing it renames
every stored tab key for existing users — do not change it. It is a public id:
another package claiming it would collide, so treat it as fixed.

## Layout

- `index.ts` — server half. Exists only to own the id; it registers nothing.
- `src/gui.tsx` — plugin wiring: panel, commands, chat link routing, Ipc providers (no `Ipc.define` here).
- `src/contract.ts` — Ipc contract `file-editor.fs.v5`, `FsClient` type and diagnostics report helper.
- `src/version.ts` — single `gui vN` build marker (`verify:live` and bundle tests read it).
- `src/state.ts` — window-wide signals: buffers, preferences, recent list, rail state.
- `src/editor.tsx` (<=1000 lines), `editor-parts.tsx`, `editor-dialogs.tsx`, `source-view.tsx` — editor logic, views, dialogs and source layer.
- `src/browser.tsx`, `launcher.tsx`, `workspace.tsx` — folder browser, Open file tab, tree rail/frame.
- `src/docs-pane.tsx`, `brand-pane.tsx`, `review-pane.tsx`, `review-state.ts` — docs/brand/review workflows.
- `src/fs-core.ts` — the only module that touches the filesystem (including `scanDocs`, `findWorkspaceFile`, `ensureDirectory`). Main process only.
- `src/markdown.ts`, `docs.ts`, `brand.ts`, `export.ts` (+ split renderer module if needed), `review.ts`, `review-store.ts`, `host-files.ts`, `enter-submit.ts` — pure/window helpers. No Node builtins.
- `src/paths.ts`, `links.ts`, `tabs.ts`, `status.ts`, `view.ts`, `recent.ts`, `browse.ts`, `tree.ts`, `reveal.ts`, `codes.ts`, `diff.ts`, `edit.ts`, `find.ts`, `highlight.ts`, `report.ts` — original pure logic.
- `test/` — Node test runner. `scripts/` — test build, live verification, live path helpers.
- `gui-experimental.cjs` — build output at the package root, never committed.

## Commands

```sh
npm install
npm run build        # gui-experimental.cjs at the package root
npm test             # builds, then runs every test
npm run test:fuzz    # property tests only; FUZZ_RUNS / FUZZ_SEED override
npm run typecheck
npm run lint         # ESLint, --max-warnings=0
npm run verify:live  # asks the running desktop app what it actually loaded
npm publish          # prepublishOnly runs typecheck, lint, build and tests
```

## Testing

`npm test` builds first, then runs 228 assertions with no app running:

| File | Guards |
|---|---|
| `paths`, `links`, `tabs`, `status`, `view`, `recent`, `browse`, `tree` | pure logic: path joining, link matching, tab ids, table parsing, wrapped-line gutters, listing caps, sorting, tree rows and keyboard picks |
| `codes` | a failure code is read from the `FILE_EDITOR:` marker, never from a word that a path or message happens to contain |
| `diff` | the disk/buffer line diff: insert, delete, replace, empty files, blank lines, trailing newlines, both numbering columns, collapsed runs, and a rewrite past the cell cap |
| `find` | literal matching, case and whole-word options, non-overlapping order, wraparound stepping, literal replacement (`$&` stays `$&`) |
| `edit` | indent/outdent/comment: caret vs selection, the line-start guard, blank lines, tab and partial units, comment tokens by extension |
| `highlight` | the tokenizer round-trips the text byte for byte in every language, keywords are whole words, SQL folds case and C does not, strings and comments stop where they should, an unterminated quote stays plain, and the size caps fall back to plain |
| `report` | the diagnostics block, the prefilled issue link, a single-line title, and the length cap GitHub accepts |
| `fs-core` | atomic writes, stale-baseline refusal, BOM/CRLF, size and UTF-8 limits, and file identity (`samePath` by device and inode) |
| `contract` | the Ipc id is versioned, and every declared method is provided by `main()` |
| `architecture` | renderer modules import no Node builtins, every `layout.open` uses `tab: "select"`, the panel uses `wide`, refs are attached |
| `bundle` | file-name layout (no `exports`), version marker matches the source, parses as CommonJS |
| `release` | a tag that disagrees with `package.json`, or has no CHANGELOG heading, is refused |
| `publish` | a real `npm pack` ships only the needed files and stays small |
| `property-paths`, `property-table`, `property-find`, `property-edit`, `property-diff`, `property-highlight`, `property-markdown`, `property-docs`, `property-brand`, `property-export`, `property-review` | generated inputs: table write/parse round-trips, exact row limits, non-overlapping matches, indent/outdent inverses, diff reconstruction, path idempotence, link rewrite idempotence, docs ordering/filtering, contrast ratio bounds, HTML escaping, review round-trips and `..` guards |
| `markdown`, `docs` | relative/wiki link rewriting for POSIX+Windows, outline/slugging, docs index and agent brief |
| `brand`, `export` | brand JSON shapes, WCAG contrast/grades, CSS safety, standalone HTML escaping, TOC and brand tokens |
| `review` | comment creation/validation, line selection, storage parsing/round-trip, review report formatting |
| `helpers`, `live-paths`, `fs-core` additions | workspace root fallback, Enter-to-submit helper, cross-OS live log paths, docs scan/find/ensureDir |
| `corpus` | the repository's own source and `docs/samples` survive the tokenizer and the table reader |
| `host-contract` | the installed host still exports every runtime symbol `gui.tsx` imports |

`npm run test:coverage` reports coverage for the modules the tests load: the
pure helpers and `fs-core`. It excludes the test files themselves. It says
nothing about `src/gui.tsx`, which never loads there and is therefore absent
from the table rather than shown at 0% — that half is covered by `verify:live`
and the bundle tests instead. The number is a baseline, not a gate.

Property tests run 200 cases per property by default. `FUZZ_RUNS` raises that
and `FUZZ_SEED` pins the sequence; the nightly fuzz workflow runs 5000 cases
with a fresh seed and files an issue carrying the seed when it fails. A
failure prints both the seed and the shrunk counterexample — keep both, then
turn the case into a fixed example test.

`npm run verify:live` asks the running app what it actually loaded:

```
ok  the plugin is registered
ok  it is active
ok  the server advertises its GUI part
ok  the GUI bundle is served
ok  the served bundle is the current build (vN)
ok  the bundle has no Node stub in its window path
ok  the app's plugin API major matches the dependency (2.2.5)
```

## Rules the tests enforce

Read these before changing anything; each one exists because it already shipped
a broken build once.

1. **Never import `node:*` from a window module.** The window bundle swaps Node
   builtins for an inert stub, so a stray `node:path` becomes the literal string
   `[inert module node:path]` at runtime. Filesystem work goes through
   `src/fs-core.ts` and the Ipc contract.
2. **Bump the Ipc contract id when adding a method.** The host keeps a contract
   registered under its id for the life of the app, so a new method answers
   `no method …` until the id changes (`file-editor.fs.vN`). Update
   `test/fixtures/ipc-contract.json` in the same commit; `test/contract.test.mjs`
   fails otherwise.
3. **Open tabs with `{ tab: "select" }`.** The default reuses the preview slot,
   which the app's built-in file viewer owns, so the tab is replaced by it.
4. **Keep the file-name layout.** `package.json` must not have an `exports` map.
   With one, the loader resolves `<name>/gui-experimental` through
   `node_modules`, which cannot work for a directory you point at directly, and
   the plugin silently loads without its GUI part.
5. **Bump `gui vN`** in `src/gui.tsx` when the bundle changes; the build test and
   `verify:live` compare it against what the app is serving.
6. **Every element ref signal needs its `ref={set…}`.** An unattached ref is a
   silent no-op.
7. **Path tests loop over `test/fixtures/paths.mjs`.** One hand-written base
   (`const base = "C:\\Users\\…"`) made every test Windows-only, so a dropped
   leading `/` in 0.2.1 broke clicking a file on macOS and nobody saw it. Add
   the base to `BASES` and let the matrix exercise it; `test/architecture.test.mjs`
   fails if a test file hardcodes one.
8. **Name a failure, do not describe it.** `src/fs-core.ts` throws `FsError`,
   whose message is `FILE_EDITOR:<CODE>` from `src/codes.ts`; the window reads
   that marker with `fsCode`. A bare `throw new Error("TOO_LARGE")` is matched
   by whatever text the message contains, so a path could decide what a failure
   means. `test/architecture.test.mjs` fails a bare `new Error(` in fs-core, and
   `status.ts` will not compile with a code that has no advice.

9. **A pure helper that parses or edits text needs a property, not only
   examples.** `test/property-*.test.mjs` found the `parseTable` row-limit
   off-by-one, the deleted quote in an unquoted field, and the root-workspace
   `relativeTo` prefix that no hand-written case covered. Properties assert
   what must hold for every input (round-trip, reconstruction, inverse), so a
   new branch is exercised instead of remembered.

10. **Keep `noUncheckedIndexedAccess` on.** It is what forced the loops in
    `diff.ts`, `highlight.ts` and `view.ts` to say why an index is in range.
    Prefer `text.charAt(i)` for strings and a bounded `!` with the invariant in
    a comment for arrays; do not weaken the flag to silence a site.

11. **No source file grows past 1000 lines.** ESLint `max-lines` (1000) and `test/architecture.test.mjs` enforce it. Split by responsibility; never raise the cap. `src/editor.tsx` sits exactly at 1000, so extract before adding to it.
12. **`npm run lint` is a gate, not advice.** It fails on warnings. The rules
    that earn that are `no-floating-promises`, `no-misused-promises`,
    `switch-exhaustiveness-check`, `solid/no-destructure` and
    `solid/reactivity` — the last one caught a tab path read outside a tracked
    scope. When a reactivity warning is genuinely intentional (a per-tab
    initialization, a host-invoked dialog callback), disable that line with the
    reason, not the rule.

## Behaviour worth preserving

- The workspace rail is host-backed: `props.screen.file.tree` loads one folder
  at a time and `file.search` answers quick open, so there is no second walk of
  the workspace. Only the selected tab's rail searches; every open tab keeps its
  render mounted.
- Writes are atomic (temp file + rename) and refuse when the file changed on
  disk since it was read; the panel asks **Reload** or **Overwrite**.
- BOM and CRLF are preserved; 2 MB and strict UTF-8 limits are enforced.
- Directory listings cap at `MAX_ENTRIES` (2000) and report the real total.
- Files that fail to open are never added to the recent list.
- `parseTable` counts its limit in data rows (the header is separate), treats a
  quote as an opener only at the start of a field, and measures a final row that
  has no trailing newline. Each of those was a real defect: exactly `limit` rows
  claimed truncation, an unquoted `"` disappeared, and the last row could slip
  past the cap.
- `relativeTo` treats a root of `/` as a complete prefix, so a workspace at the
  filesystem root still produces relative paths.
- `canonicalPath` does not trim. A trailing space is a legal POSIX file name,
  and trimming made a second call on an already-canonical path return a
  different file. Trim typed input at the entry point (`submitPath`, the
  dialogs), not inside the function every tab key passes through.
- **File identity comes from the filesystem, not the string.** `samePath`
  compares `dev` and `ino`, so `Foo.ts` and `foo.ts` on a case-insensitive
  volume are one file with one buffer. Comparing paths as text gives two tabs,
  two drafts and a silent last-save-wins.
- The conflict bar's **Compare** and the menu's **Compare with disk** show a line
  diff of disk against buffer. Keep it read-only: the value is that it changes
  nothing while the user decides.
- `Tab` is taken by the editor, so it must always be handled: indent a caret,
  indent or outdent a selection, and never let focus leave the textarea. The
  same goes for `Ctrl/Cmd+F` (open find) and `Ctrl/Cmd+/` (comment), which are
  the three keys a code editor is expected to own.
- Creating and saving-as never truncate by surprise: **New file** refuses an
  existing path, **Save as…** asks twice, and both go through `forceWrite` only
  after that check. Save-as marks the buffer clean *before* closing the tab,
  because `onCleanup` flushes a dirty buffer to the old path.
- Syntax highlighting is a second layer under the textarea, never a replacement
  for it: undo, IME, autosave, selection and key handling must keep coming from
  the native control. The layer is sized to `clientWidth`/`clientHeight` by
  `measurePaint()`, because sizing it to the wrapper makes the scrollbar wrap
  the two layers at different columns.
- A failed read or write is logged in the main process (`io()` in `main()`), and
  **Copy diagnostics** / **Report a problem** in the editor menu carry the build
  marker, contract id, platform, file and last status line. A report without
  those costs a round trip for each.

## Publishing

This fork releases from GitHub only (no npm publish; upstream owns the npm name).

1. `npm run verify:live -- --strict` against the OpenCode Desktop version you
   claim to support. Record the tested version in the README compatibility table.
2. Bump `version` in `package.json`, update `src/version.ts` (`gui vN`), and add
   a `CHANGELOG.md` heading for the version.
3. Push a `v*` tag. `.github/workflows/publish.yml` runs typecheck/lint/tests on
   Linux, Windows and macOS, checks the tag against the changelog, packs the
   plugin and creates a GitHub Release with the tarball attached (an existing
   release is left alone, so re-runs are safe).
4. Do not keep a second editor plugin installed while testing this fork: both
   claim the plugin id `file-editor`.
