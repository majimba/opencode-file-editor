# opencode-file-editor-plus

A fork of [cheejiayuan512/opencode-file-editor](https://github.com/cheejiayuan512/opencode-file-editor) tuned for a macOS docs workspace: the same tabbed file editor with conflict guard, diff, find/replace and Markdown/CSV preview, plus **docs navigation, wiki links, brand preview, review notes, HTML export and AI-agent-ready docs/review artifacts**.

Built for OpenCode Desktop. Local-only: it reads and writes the files you point it at and never calls the network.

Requires **OpenCode Desktop 2.2.5 or newer**. Tested live on **macOS 2.5.1**; path logic is unit-tested against Windows, macOS and Linux fixtures and CI runs the suite on all three.

## What the fork adds

| Workflow | Where | What it does |
|---|---|---|
| **Docs navigator** | `/docs`, or launcher → **Docs** | Scans workspace Markdown (bounded, skips hidden/build/dependency folders), searches by title/path, shows heading previews, previous/next doc navigation, writes `.opencode/docs-index.md`, copies an **agent brief** with the docs map plus the active doc. |
| **Wiki links** | Markdown preview | `[[Page]]`, `[[Page\|Label]]` and `[[Page#Section]]` become clickable links; missing pages open in the editor's create-file flow. Relative Markdown links and images resolve against the **document's folder**, not the session root. |
| **Preview outline** | Markdown preview | "On this page" heading list jumps to sections. |
| **Brand preview** | `/brand`, or launcher → **Brand preview** | Reads `brand.json` / `brand/brand.json` / `brand/tokens.json` / `.opencode/brand.json` / `design/brand.json` / `design/tokens.json`; renders palette swatches with WCAG contrast grades, type specimens and copy-ready CSS variables. Falls back to a sample kit and can create a `brand.json` template. |
| **Review notes** | Editor menu → **Add review note…**, `/review` | Line- or selection-anchored comments saved per workspace in localStorage; resolve/reopen/delete; grouped by file; copy a Markdown review report or write `.opencode/review.md`. |
| **Export** | Editor menu → **Export as HTML…** | Standalone, print-friendly HTML with optional table of contents, resolved local links/images and brand CSS tokens when a brand file exists. |
| **Agent handoff** | Docs / Review tabs | `.opencode/docs-index.md` is a machine-readable docs map; `.opencode/review.md` or **Copy for agent** is an actionable review report. Paste **Copy agent brief** into an agent chat when you want it to start from the active doc. |

The original editor features stay: tabs restored per session, autosave, conflict guard with Reload/Overwrite/Compare diff, atomic writes, BOM/CRLF preservation, CSV/TSV tables, syntax highlighting, find/replace, indent/comment, new file/save as, workspace tree, quick open, recent files, diagnostics and chat file-link opening.

## macOS fixes in 0.6.0

- **Relative links in Markdown preview** resolve against the Markdown file's directory and become `file://` URLs before the host renderer sees them; spaces, `#` and `%` are encoded and heading anchors are preserved. This fixes the macOS case where clicking `references.md` in `docs/guide.md` looked for `references.md` at the workspace root.
- **Enter submits path fields** (open file, New file, Save as, review note, export). `Ui.TextInput.onSubmit` did not fire in Desktop 2.5.1/macOS, so a bubbling keydown handler calls the same submit action; IME composition and Shift+Enter are ignored.
- **Workspace root fallback** accepts `file.root`, then `file.absolute` (Desktop 2.4.1 shape), then the session directory.
- **File tree stability**: expanding/collapsing keeps the rail's scroll position, the active file's ancestors expand and scroll into view, and horizontal scrolling is enabled.
- **`npm run verify:live`** finds the macOS logs (`~/Library/Application Support/ai.opencode.desktop/logs`) and CLI version file (`/Applications/OpenCode.app/Contents/Resources/opencode-cli.version`).

## Install (local checkout)

```sh
git clone https://github.com/majimba/opencode-file-editor.git
cd opencode-file-editor
npm ci
npm run build
```

Point OpenCode's global config at the checkout (absolute path, not npm):

```jsonc
// ~/.config/opencode/opencode.jsonc
{
  "plugins": ["/absolute/path/to/opencode-file-editor"]
}
```

Remove any existing `opencode-file-editor@0.5.2` entry from the same `plugins` array first. Both packages claim the plugin id `file-editor`; having both installed gives you two editor tabs fighting over one file. Reload with `/reload` or reopen OpenCode Desktop (a full app restart also refreshes the plugin's Ipc contract after an update). Open the panel with `Cmd+Shift+E` / `Ctrl+Shift+E`, `/editor`, or **+ → File editor**.

### Rollback

Before editing the config, back it up:

```sh
cp ~/.config/opencode/opencode.jsonc ~/.config/opencode/opencode.jsonc.bak-$(date +%Y%m%d-%H%M%S)
```

To roll back, replace the absolute checkout path in `plugins` with `"opencode-file-editor@0.5.2"` (or restore the backup file), then run `/reload` or reopen OpenCode Desktop. Open tabs keyed by `file-editor` remain compatible; stored review notes stay in localStorage under `file-editor:reviews:<workspace>`.

## Use

- **Open a file**: click a path in chat, type one in the **Open file** tab (`src/App.tsx`, `~/notes.md`, `../other/file.ts`), or pick from **Recent** / **Browse files**.
- **Docs**: `/docs` or the launcher's **Docs** button. Click a doc to open it, type in the filter to narrow the list, use **Write index** to create/update `.opencode/docs-index.md`, and **Copy agent brief** to copy a context pack. **Previous/Next doc** steps through the sorted list. In a Markdown preview, the right-hand outline jumps between headings.
- **Wiki links**: write `[[Design System]]`, `[[Design System|the system]]` or `[[Design System#Colour]]`. Targets resolve relative to the current document and get `.md` when no extension is given. Missing pages open in the editor with a **Create file** prompt.
- **Brand**: create `brand.json` at the workspace root (or use **Create brand.json** in the Brand tab):

  ```json
  {
    "name": "Luminary",
    "tagline": "Creative intelligence, grounded in Lusaka.",
    "colors": { "ink": "#141413", "cream": "#f4efe4", "amber": "#d9a441" },
    "fonts": {
      "heading": "Georgia, serif",
      "body": "system-ui, sans-serif",
      "mono": "ui-monospace, monospace"
    },
    "logo": "assets/logo.svg"
  }
  ```

  The Brand tab shows WCAG contrast of each hex colour against white/black, a type specimen, and the generated CSS variables (**Copy CSS**). The same tokens style **Export as HTML**.
- **Review notes**: open a file in Source view, select text (or put the caret on a line), then **file actions (⋯) → Add review note…**. Open **Review** from the launcher or `/review` to resolve, reopen, delete, **Copy for agent**, or **Write report** (`.opencode/review.md`).
- **Export HTML**: in a Markdown file, **⋯ → Export as HTML…**. The default path replaces `.md` with `.html`; an existing file asks for a second confirmation before replacing it.
- **Save**: autosave after a pause; `Cmd/Ctrl+S` saves now; conflicts offer Compare, Reload, Overwrite.

### Working with an AI agent

1. Open the **Docs** tab and press **Write index** once (or after docs change). Commit or leave `.opencode/docs-index.md` where the agent can read it.
2. Use **Copy agent brief** to paste the workspace root, docs list, headings and active doc into the agent chat; or point the agent directly at `.opencode/docs-index.md`.
3. Leave review notes while reading the agent's output, then **Write report** or **Copy for agent**. The report uses workspace-relative paths plus line numbers and quoted text, so the agent can act without guessing.
4. Re-run **Write index** after adding wiki pages so the map stays current.

## Limits and honest gaps

- 2 MB per file; UTF-8 only. Binary or invalid UTF-8 files fall back to the app preview.
- Docs scan caps at 500 Markdown files, depth 8 and 6,000 directory entries; it skips hidden folders (including `.opencode` so the generated index does not index itself), `node_modules`, `dist`, `build`, `out`, `coverage`, `target` and `vendor`.
- Brand colours accept hex, `rgb()/rgba()/hsl()/hsla()` and a small named set; contrast grades are computed for hex only. Fonts are trimmed/sanitised, not validated.
- Review notes live in localStorage for the workspace; clearing site/app storage loses notes that were not exported. Export a report to keep them.
- HTML export uses a compact built-in Markdown renderer (headings, lists, tables, code fences, quotes, links/images, basic emphasis), not a full CommonMark implementation. Raw HTML in Markdown is escaped, not rendered.
- Wiki links use a `wiki:` URL handled by this plugin's LinkHandler; links only navigate inside OpenCode's session screen. Exported HTML renders wiki links as styled text, not cross-document links.
- Upstream issues intentionally not solved in 0.6.0: remote-workspace file access (#10/#11), clickable task-list checkboxes in Markdown preview (#17), expansion/scroll state across session tab switches (#19/#20), and deep tree-label truncation (#21, partially mitigated by horizontal rail scrolling).
- `npm install` alone does not install the plugin; OpenCode only loads what `opencode plugin add` installs or what the `plugins` config points at.

## Compatibility

| opencode-file-editor-plus | OpenCode Desktop | `@opencode/plugin` | Launched on |
|---|---|---|---|
| 0.6.x | 2.2.5+ (tested 2.5.1) | ^2.2.5 | macOS |

Upstream 0.5.x was launched on Windows 2.2.6. The test suite includes POSIX and Windows path fixtures, and CI runs on Ubuntu, Windows and macOS.

## Development

```sh
npm ci
npm run build        # gui-experimental.cjs at the package root
npm test             # builds, then runs the suite
npm run test:fuzz    # property tests only; FUZZ_RUNS / FUZZ_SEED override
npm run typecheck
npm run lint         # ESLint --max-warnings=0, including max-lines 1000 per source file
npm run verify:live  # asks the running app what it actually loaded (--strict to fail when closed)
```

The package deliberately has **no `exports` map**: OpenCode resolves a plugin's parts by file name at the package root (`index.ts`, `gui-experimental.cjs`). `gui.tsx` is only the wiring file; `contract.ts`, `state.ts`, `editor.tsx`, `source-view.tsx`, `workspace.tsx`, `docs.ts`, `markdown.ts`, `brand.ts`, `export.ts`, `review.ts` and the docs/brand/review panes hold the rest. Every source file is capped at 1000 lines by ESLint.

`scripts/verify-live.mjs` checks registration, active state, GUI advertising, served bundle marker (`gui v42`), no Node stub in the window path, and the host API major. On macOS it reads the app's `main.log` and `opencode-cli.version` automatically.

## Credits and license

Forked from [`cheejiayuan512/opencode-file-editor`](https://github.com/cheejiayuan512/opencode-file-editor) (v0.5.2 + its test/lint commits) by JIAYUAN, MIT licensed. Upstream MIT copyright and license text are preserved in [LICENSE](LICENSE); fork modifications copyright 2026 Chawana Maseka. Fork changes live in this repository's git history and [CHANGELOG.md](CHANGELOG.md).
