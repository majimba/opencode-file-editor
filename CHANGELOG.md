# Changelog

## 0.6.0

The macOS workspace fork: same file editor, plus docs navigation, wiki links, brand preview, review notes and export workflows.

- **Fixed macOS: relative Markdown links.** Preview links now resolve against the document's own folder (not the session workspace root), preserve `#anchors`, and handle spaces, `#` and `%` in paths. Rewriting happens before the host renderer sees the Markdown.
- **Fixed macOS: Enter in path fields.** `Ui.TextInput.onSubmit` did not fire in OpenCode Desktop 2.5.1 on macOS; the open-file field, New file, Save as, review note and export dialogs now submit from a bubbling Enter handler (IME and Shift+Enter excluded). The rail filter already had its own handler.
- **Fixed: workspace root compatibility.** Desktop versions that expose the workspace root as `file.absolute` instead of `file.root` no longer lose tree/open-file canonicalisation (upstream issue #12 shape); session directory is the last fallback.
- **Fixed: tree stability.** Expanding/collapsing folders and revealing the active file keep the rail's scroll position, and the active file's ancestor folders expand automatically when the tree is visible (upstream #18/#22 shape). Horizontal scrolling is enabled in the rail.
- **Fixed: verify:live on macOS.** The live check discovers `~/Library/Application Support/ai.opencode.desktop/logs` and the `/Applications/OpenCode.app` CLI version file; Windows paths still work.
- **Docs navigator** (`/docs` or launcher → Docs): bounded workspace Markdown scan, search, headings preview, previous/next doc navigation, "Write index" writes `.opencode/docs-index.md`, "Copy agent brief" copies a ready-to-paste context pack for an AI agent.
- **Markdown preview navigation + wiki links**: an "On this page" outline jumps between headings; `[[Page]]`, `[[Page|Label]]` and `[[Page#Section]]` links become clickable wiki links that open (or offer to create) the target doc. Relative links resolve per document.
- **Brand preview** (`/brand` or launcher → Brand preview): reads `brand.json`, `brand/brand.json`, `brand/tokens.json`, `.opencode/brand.json`, `design/brand.json` or `design/tokens.json`; shows palette swatches with WCAG contrast grades, type specimens and copy-ready CSS variables. Falls back to a sample kit and can create a `brand.json` template.
- **Review notes** (`/review` or launcher → Review notes): add line/selection-anchored comments from the editor menu, persisted per workspace in localStorage; resolve/reopen/delete; copy a Markdown review report or write `.opencode/review.md` for an agent.
- **Export HTML**: export the current Markdown document to a standalone, print-friendly HTML file with optional table of contents, resolved local links/images and brand CSS tokens when a brand file exists.
- **Editor menu shortcuts** to Docs, Brand preview and Review notes.
- **Structure and guardrails**: `gui.tsx` (3361 lines upstream) split into contract/state/editor/browser/workspace/source-view/dialogs/panes; ESLint `max-lines` cap of 1000 lines per source file enforced in `npm run lint`.
- **IPC contract v5**: adds `scanDocs`, `findFile` and `ensureDir`; fixture updated.
- **Tests**: new pure modules for Markdown rewriting/wiki links, docs index/agent brief, brand parsing/contrast, HTML export escaping/branding, review comments/report, host root fallback and Enter-to-submit, plus property tests and fs-core scan/find/ensureDir coverage.
- **Packaging**: renamed package to `opencode-file-editor-plus` (plugin id stays `file-editor`), preserved upstream MIT notice, added fork copyright, macOS 2.5.1 verification notes, rollback instructions and GitHub release workflow (no npm publish).

Known upstream issues intentionally left open in this release: remote-workspace file access (#10/#11), clickable task-list checkboxes in Markdown preview (#17), expansion/scroll state across session tab switches (#19/#20), and horizontal truncation of deeply nested tree labels (#21, partially mitigated by rail horizontal scrolling).

## Unreleased

- **Fixed: the table cap was off by one.** A CSV/TSV with exactly as many rows
  as the cap claimed it had been truncated, and a final row without a trailing
  newline could slip past the cap entirely. The limit now counts data rows and
  measures the last row too.
- **Fixed: a quote in an unquoted field was deleted.** `He said "hi",x` lost the
  quotes and could shift the columns. A quote now opens a field only at its
  start, as RFC 4180 requires.
- **Fixed: a workspace at `/` could not produce a relative path.**
  `relativeTo("/", "/a")` built a `//` prefix and returned `/a`.
- **Fixed: a path ending in a space changed on its second normalization.**
  `canonicalPath` trimmed its input, so a legal POSIX name like `note ` became
  `note` when an already-canonical path was canonicalized again — a different
  file. Trimming now happens only at the input boundary.
- **Tooling: the checks now cover the parts the examples missed.** ESLint with
  type-aware and Solid rules (and `--max-warnings=0`), `noUncheckedIndexedAccess`
  plus stricter switch/index flags, property tests for the table, find, edit,
  diff, path and tokenizer helpers, a corpus of the repository's own files, and
  a runtime check that the installed host still exports what the panel imports.
  CI lints, tests the minimum Node version, runs CodeQL and reviews dependency
  diffs; nightly jobs raise the fuzz budget and file an issue with the failing
  seed, or report a host release that broke the suite. Bug reports now use an
  issue form that requires the diagnostics block.

## 0.5.2

A bug check over the four feature releases, not a new feature.

- **Shift+Tab** did nothing at column 0, and inside the indentation removed only
  the spaces to the left of the caret (1 of 4 spaces). It now outdents the line
  by one unit wherever the caret sits in the indentation.
- `Ctrl/Cmd+/` on a format with no line comment (JSON, CSS, Markdown) still typed
  a `/` on macOS, which would have corrupted the file. The keystroke is now
  always taken.
- **Enter in the find box skipped the match the caret was inside.** Stepping now
  starts from the match that contains the caret, in both directions.
- The **Aa** case toggle did not re-count until the next keystroke.
- An open **diff kept describing the pre-save state** after a save made the disk
  and the buffer the same text; it now says there is no difference.
- Highlighting: an unterminated quote is left plain, so an apostrophe in JSX
  prose no longer colours the rest of the line as a string; and a Python
  triple-quoted string is one token rather than three.
- **New file** refreshes the browser listing, which was a snapshot taken when
  the folder was opened.

## 0.5.1

- **Fixed:** opening **Find in file…** from the menu while a diff was on screen
  left the find bar hidden behind it. Find closes the diff now.
- **Fixed:** the colour layer could break a long word where the textarea does
  not, so a minified line or a long URL wrapped in two different places. It now
  wraps exactly as the plain control does.

## 0.5.0

- **Syntax highlighting** in the source view for the formats that make up most
  of a workspace: JavaScript and TypeScript, JSON, CSS, Python, shell, Ruby, SQL,
  YAML, TOML, C-family (C, C++, C#, Java, Kotlin, Swift, Dart, PHP), Go, Rust and
  Lua. Comments, strings, numbers, keywords and literals get colour; everything
  else stays the theme's text colour. The host's syntax variables are used when
  it defines them.
- The colour layer is painted under the textarea rather than replacing it, so
  undo, autosave, IME composition, selection and the keyboard all still come
  from the native control. The layer is sized to the textarea's client box, so
  the scrollbar cannot make the two wrap at different places.
- **Highlighting turns itself off** instead of guessing: a format with no
  tokenizer, a file over 80 KB or 12,000 tokens, and while an input method is
  composing text. The textarea then shows plain text exactly as before.
- The tokenizer is pure (`src/highlight.ts`) and its test asserts the one thing
  that must never break: the tokens rejoin to the original text byte for byte,
  across every supported language.

## 0.4.2

- **The panel can create files.** Opening a path that does not exist no longer
  ends in "Load failed": it offers **Create file**, and the file browser has a
  **New file** button that creates one in the folder you are looking at. Creating
  over an existing file is refused rather than truncating it.
- **Save as…** writes the buffer to another path and moves the tab with it. An
  existing target asks for a second click before it is replaced, and naming the
  current path is just a save. The old tab no longer keeps a pending autosave
  that would rewrite the file you saved away from.
- Opening a path now distinguishes "does not exist" from "not text", which is
  why the old message was wrong in both cases.

## 0.4.1

- **Find and replace** — `Ctrl/Cmd+F`, or **Find in file…** in the menu. Literal
  matching (a query is text, never a pattern), case toggle, `3 of 17`, previous
  and next with wraparound, replace one or all. Matches are recomputed from the
  buffer on every keystroke, so a stale span can never be replaced.
- **Tab indents and Shift+Tab outdents.** Tab used to move focus out of the
  textarea, which is broken for code. A selection indents every line it touches
  and skips blank lines; a selection ending at a line start does not take the
  line below with it.
- **`Ctrl/Cmd+/` comments or uncomments the selected lines**, with the token the
  format actually uses (`//`, `#`, `--`). Files without line comments — JSON,
  CSS, Markdown — say so rather than writing something invalid.

## 0.4.0

- **Compare with disk.** When the agent changes a file that is open here, the
  panel offered Reload or Overwrite with nothing to look at: Reload drops the
  buffer, Overwrite drops the disk, and either can be the wrong click. The
  conflict bar now has **Compare**, and the menu has **Compare with disk** at any
  time. Lines only on disk are red, lines only in the buffer are green, with
  both line numbers, three lines of context and long unchanged runs collapsed.
- The diff is a pure module (`src/diff.ts`) with tests for insertion, deletion,
  replacement, empty files, blank lines, trailing newlines, numbering on both
  sides, and a rewrite too large to diff line-by-line — which degrades to
  "these lines changed" instead of hanging.
- The comparison is never truncated silently: past 4,000 rows the view says so.

## 0.3.0

- **Report a problem** in the editor menu opens a GitHub issue with the
  diagnostics already filled in: build marker, contract id, platform, file,
  view, size and the last status line, above two questions. Copy diagnostics
  still copies the same block, and is the fallback when there is no browser.
- **Failures are named instead of guessed.** Main throws `FILE_EDITOR:<CODE>`,
  and the window reads the marker rather than searching the message for a word.
  `EACCES` on `notes/TOO_LARGE.md` was reported as "File is over 2 MB"; it now
  says what happened. An unnamed failure shows its first line instead of a
  stack, and `BINARY` has advice for the first time.
- **`verify:live` retries** a 404 or a missing plugin three times before failing,
  and prints the plugins the app did list. It reported two false failures while
  the app was reloading.
- Clipboard writes go through the host's `ctx.system.copy`, not
  `navigator.clipboard`.

## 0.2.6

- **Fixed: one file under two spellings was two buffers.** Tabs and drafts were
  keyed by the path's exact text, so on a case-insensitive volume (macOS APFS,
  Windows NTFS) `Foo.ts` and `foo.ts` opened two tabs over one file, and
  whichever autosaved last silently overwrote the other's edits. Opening a file
  now asks the filesystem whether it is one the panel already holds
  (`sameFile`, device plus inode) and reuses that tab. The Ipc contract moves to
  `file-editor.fs.v4`.
- **A failed read or write is logged**, with the method and the error, in the
  app log where a report can quote it.
- **Copy diagnostics** in the editor menu puts the build marker, contract id,
  platform, file, view, size and last status line on the clipboard.
- **Coverage is measured** (`npm run test:coverage`, reported on CI for Linux).
  It covers the pure helpers and `fs-core` only; the panel cannot run outside
  the host. Report-only: no threshold yet.

## 0.2.5

- **A panel error now stays in the panel.** An error boundary shows what
  happened and a "Try again" button, instead of the error reaching the host.
  A tab list that fails to build falls back to the launcher rather than leaving
  the strip blank. A crash report can now say something.
- **Releases refuse a tag that disagrees with `package.json`.** Tagging `v0.3.0`
  on a `0.2.5` package published nothing — that version already existed — and
  still created the release, so the mismatch was invisible. The tag must now
  match the version and have a CHANGELOG heading.
- **Dependabot watches the host and the actions**, and a nightly job runs the
  suite against the newest published `@opencode/plugin`, which is the one
  dependency that can break the plugin without a commit here.

## 0.2.4

- **Fixed: a `~` base could lose its meaning.** Walking up far enough through
  `..` popped the home marker, leaving a relative path that the main process then
  resolved somewhere else. `..` now stops at the drive, the filesystem root and
  the home folder.
- **Tests run against Windows, macOS and Linux path fixtures**, instead of one
  hand-written Windows base. `test/architecture.test.mjs` fails a test that
  hardcodes a base.
- **CI runs the suite on Ubuntu, Windows and macOS**, and the publish job now
  waits for that matrix, so a one-platform regression cannot reach npm.

## 0.2.3

- **Fixed: breadcrumb clicks on macOS and Linux opened the wrong folder.** The
  segments came back without the leading `/`, so clicking one in the Browse tab
  or the editor header resolved against the home directory. "C:" already carries
  its own root, which is why Windows was unaffected.
- **Fixed: a workspace-relative check ignored case on Linux.** `relativeTo`
  lowercased both sides, so `/home/me/Rep` matched `/home/me/rep/a.ts` and a file
  outside the workspace was presented as if it were inside. Only a Windows drive
  letter is now compared case-insensitively.

## 0.2.2

- **Fixed: clicking a file did nothing on macOS and Linux.** Joining a
  workspace-relative path onto a POSIX root dropped the leading `/`, so the tab
  was keyed by `Users/me/app/a.ts` instead of `/Users/me/app/a.ts`. The main
  process then resolved that relative path against the base a second time and
  the read failed. Windows paths (`C:/…`) never lost a slash, which is why it
  only showed up off Windows.
- Opening a path that cannot be read (deleted between listing and clicking, or a
  folder) now reports "not a text file" instead of throwing out of the Ipc
  handler.

## 0.2.1

- README previews now show the workspace rail and quick open. The demo gained a
  quick-open frame, and `docs/preview.html` renders the tree so the screenshots
  can be regenerated.

## 0.2.0

- **Workspace tree** in a collapsible sidebar, beside every file tab. It reads
  the app's own file model: folders load as you open them, ignored files stay
  muted, and the rail survives tab switches.
- **Quick open**: type in the rail's filter for fuzzy path results, move with
  `Up`/`Down`, and press `Enter` to open. `Esc` clears the filter.
- The rail's width and open state are the app's shared panel sidebar, so they
  persist across restarts; drag its edge to resize.
- No new Ipc method: updating from 0.1.x needs no app restart.

## 0.1.6

- The **File editor** entry in the `+` menu now shows the panel instead of
  collapsing the side pane. The menu renders inside the pane, so the old
  `side.toggle` closed the region the click came from.
- `Ctrl/Cmd+Shift+E` keeps toggling: it closes the panel only when the panel is
  on screen, and shows it when the region is showing Review, Browser or Terminal.

## 0.1.5

- Preview images and the demo GIF are cropped to the panel, with no empty canvas
  around them.

## 0.1.4

- README: animated demo covering the table view, source editor, Markdown preview
  and folder browser.
- Sample files to try the panel with (`docs/samples`): a CSV, a Markdown file and
  a TypeScript module.
- README: testing matrix and live-check output moved to `AGENTS.md`, so the
  package page stays focused on using the plugin.

## 0.1.3

- README rewritten for public readers: explicit requirement line, `Ctrl/Cmd`
  shortcuts, user-level troubleshooting, and absolute links so they resolve on
  npmjs.com as well as GitHub.
- Preview images regenerated with neutral paths (no personal username in the
  breadcrumbs).

## 0.1.2

- README: preview images for the table view, folder browser and source editor.
- The previews are generated from `docs/preview.html` with sample data.

## 0.1.1

- README: npm version, downloads, license, CI and stars badges.
- README: explain that `npm install` alone does not register the plugin.
- CI: OIDC publish workflow for `v*` tags (provenance, no token, no OTP).

## 0.1.0

First release for OpenCode Desktop.

- File editor panel with one tab per file, restored per session.
- Autosave, `Ctrl/Cmd+S`, undo/redo, and a draft that survives tab switches.
- Writes are atomic and guarded: a file changed on disk stops autosave and asks
  to **Reload** or **Overwrite** instead of clobbering it.
- BOM and CRLF are preserved; files over 2 MB or non-UTF-8 are refused.
- Markdown preview rendered by the app's own renderer, with a Source toggle.
- CSV/TSV table view with row numbers and zebra rows.
- Line-number gutter, word wrap, and auto-save toggles (wrap-aware numbers).
- Clickable breadcrumb and a folder browser to find files without leaving the
  panel; files and folders are colour-coded.
- Recent files on the **Open file** tab.
- `Reveal in file manager` and `Copy relative path`.
- Opens file links from chat in a new tab instead of the read-only preview.
