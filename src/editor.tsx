// The file editor tab: loading/saving/conflict handling, find/replace, undo
// history, menus, export and review note capture. Presentational pieces live
// in editor-parts.tsx and source-view.tsx so this file stays under the line cap.
import { For, Show, createMemo, createSignal, onCleanup, onMount } from "solid-js";
import type { Dialogs, System, Ui, UiMenuEntry } from "@opencode/plugin/gui";
import type { FsClient } from "./contract";
import { buildReport } from "./contract";
import {
  ConflictBar,
  DiffView,
  FindBar,
  MissingBar,
  PreviewView,
  StatusBar,
  pathTrail,
  TableView,
} from "./editor-parts";
import { findMatches, matchAt, matchIndexAt, replaceAll, stepMatch } from "./find";
import { counts, diffLines, toDisplay, type DiffLine } from "./diff";
import { folderOf, isMarkdown, isTextPath } from "./links";
import { relativeTo } from "./paths";
import { composeReport } from "./report";
import { reviewCounts } from "./review";
import { loadReviewsFor, reviewComments } from "./review-state";
import { SourceView, type SourceHandle } from "./source-view";
import { autoSave, buffers, bump, lineNumbers, rememberRecent, wordWrap } from "./state";
import { explain, isExternalChange } from "./status";
import { BRAND, DOCS, REVIEW } from "./tabs";
import { Launcher } from "./launcher";
import { delimiterFor, isTablePath, parseTable } from "./view";
import type { EditResult } from "./edit";
import {
  openExportDialog,
  openReviewNoteDialog,
  openSaveAsDialog,
} from "./editor-dialogs";

export function Editor(props: {
  fs: FsClient;
  base: () => string;
  path: string;
  open: (path: string) => void;
  browseFolder: (path: string) => void;
  openSettings: () => void;
  openSpecial: (id: string) => void;
  ui: Ui;
  system: System;
  dialogs: Dialogs;
  /** Close this tab, for an action that moved the buffer elsewhere. */
  discard: () => void;
}) {
  // This component is mounted once per tab and `props.path` is that tab's
  // identity, so these reads initialize the signals for this mount. A different
  // path arrives as a different tab, not as a changed prop.
  /* eslint-disable solid/reactivity -- per-tab initialization */
  const launcher = !props.path;

  const [pathInput, setPathInput] = createSignal(props.path);
  const [text, setText] = createSignal("");
  const [status, setStatus] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [dirty, setDirty] = createSignal(false);
  const [conflict, setConflict] = createSignal(false);
  // The diff currently on screen, if any: the disk version against the buffer.
  const [compare, setCompare] = createSignal<{
    rows: DiffLine[];
    added: number;
    removed: number;
  } | null>(null);
  const [findOpen, setFindOpen] = createSignal(false);
  const [findQuery, setFindQuery] = createSignal("");
  const [findReplace, setFindReplace] = createSignal("");
  const [findCase, setFindCase] = createSignal(false);
  const [findAt, setFindAt] = createSignal(0);
  // A path that was opened but does not exist: offered as a file to create.
  const [missing, setMissing] = createSignal<string | null>(null);
  let findInput: HTMLInputElement | undefined;
  let source: SourceHandle | undefined;
  const [view, setView] = createSignal<"source" | "preview" | "table">(
    isTablePath(props.path)
      ? "table"
      : isMarkdown(props.path)
        ? "preview"
        : "source",
  );
  /* eslint-enable solid/reactivity */

  const autosaveMs = 900;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let saving = false;
  let queued = false;
  let version = 0;
  let fileSeq = 0;
  let baseline = "";
  let history: string[] = [""];
  let historyIndex = 0;
  let lastChangeAt = 0;

  const stamp = () =>
    new Date().toLocaleTimeString(undefined, {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });

  function cancelAutosave() {
    clearTimeout(timer);
    timer = undefined;
  }

  function scheduleAutosave() {
    cancelAutosave();
    // A conflict is a decision for the user, not something to retry on a timer.
    if (!dirty() || conflict()) return;
    if (!autoSave()) return;
    timer = setTimeout(() => void save(true), autosaveMs);
  }

  // Keep the shared buffer in step so a tab switch does not lose the draft.
  function persist() {
    if (!props.path) return;
    const next = text();
    const nextDirty = next !== baseline;
    const previous = buffers.get(props.path);
    buffers.set(props.path, { text: next, baseline, dirty: nextDirty });
    if (!previous || previous.dirty !== nextDirty) bump();
  }

  function resetHistory(value: string) {
    history = [value];
    historyIndex = 0;
    lastChangeAt = 0;
  }

  function recordHistory(value: string, big: boolean) {
    const now = Date.now();
    const coalesce =
      !big && now - lastChangeAt < 500 && historyIndex === history.length - 1;

    if (coalesce) {
      history[historyIndex] = value;
    } else {
      history = history.slice(0, historyIndex + 1);
      history.push(value);
      historyIndex = history.length - 1;
      if (history.length > 100) {
        history.shift();
        historyIndex -= 1;
      }
    }

    lastChangeAt = now;
  }

  function applyHistory(value: string) {
    version += 1;
    setText(value);
    lastChangeAt = 0;
    const changed = value !== baseline;
    setDirty(changed);
    setStatus(changed ? "Unsaved changes…" : "Saved state");
    persist();
    if (changed) scheduleAutosave();
  }

  function undo() {
    if (historyIndex <= 0) return;
    historyIndex -= 1;
    applyHistory(history[historyIndex] ?? "");
  }

  function redo() {
    if (historyIndex >= history.length - 1) return;
    historyIndex += 1;
    applyHistory(history[historyIndex] ?? "");
  }

  function edit(value: string) {
    if (value === text()) return;
    const big = Math.abs(value.length - text().length) > 20;
    version += 1;
    setText(value);
    recordHistory(value, big);
    setDirty(true);
    setStatus("Unsaved changes…");
    persist();
    scheduleAutosave();
  }

  // Best effort: keep the file being left before switching to another one.
  async function flushCurrent() {
    const target = props.path;
    const content = text();
    if (!target || !dirty()) return;
    // Never flush an empty buffer over a file that had content.
    if (content.length === 0 && baseline.length > 0) return;
    // An unresolved conflict stays unresolved; the user decides.
    if (conflict()) return;

    cancelAutosave();
    try {
      await props.fs.write({
        path: target,
        base: props.base(),
        text: content,
        expected: baseline,
      });
      baseline = content;
      if (text() === content) setDirty(false);
      persist();
    } catch (error) {
      if (isExternalChange(error)) {
        setConflict(true);
        setStatus("The file changed on disk. Reload or Overwrite.");
        return;
      }
      // A failed flush must not block opening another file.
    }
  }

  async function load(target = props.path, base = props.base(), force = false) {
    if (!target) {
      setStatus("Enter a file path first.");
      return;
    }

    // Opening a different file would discard the edits the conflict is about.
    if (conflict() && !force) {
      setStatus("Resolve the change to this file first — Reload or Overwrite.");
      return;
    }

    await flushCurrent();

    // Abandon any pending autosave and stop reporting results for the previous file.
    cancelAutosave();
    const seq = ++fileSeq;
    setBusy(true);
    try {
      if (!isTextPath(target)) {
        if (seq === fileSeq)
          setStatus("Not a text file — open it through the normal preview.");
        return;
      }

      // Distinguish "gone" from "not text": a path the user typed is often a
      // file that does not exist yet, and offering to create it is the only way
      // this panel can produce a new file.
      if (!(await props.fs.exists({ path: target, base }))) {
        if (seq === fileSeq) {
          setMissing(target);
          setStatus("That file does not exist yet.");
        }
        return;
      }

      if (!(await props.fs.isText({ path: target, base }))) {
        if (seq === fileSeq)
          setStatus("Not a text file — open it through the normal preview.");
        return;
      }
      const result = await props.fs.read({ path: target, base });
      if (seq !== fileSeq) return;
      setText(result.text);
      // A diff of the text we just replaced would be a lie.
      setCompare(null);
      setMissing(null);
      setPathInput(target);
      baseline = result.text;
      resetHistory(result.text);
      setDirty(false);
      setConflict(false);
      version = 0;
      persist();
      rememberRecent(target);
      const shape = result.eol === "crlf" ? "CRLF" : "LF";
      setStatus(`Loaded ${target} — ${shape}${result.bom ? " + BOM" : ""}`);
    } catch (error) {
      if (seq === fileSeq) setStatus(`Load failed: ${explain(error)}`);
    } finally {
      if (seq === fileSeq) setBusy(false);
    }
  }

  async function save(auto = false, force = false) {
    if (auto && (!dirty() || conflict())) return;

    const target = props.path;
    if (!target) {
      if (!auto) setStatus("Enter a file path first.");
      return;
    }

    if (saving) {
      queued = true;
      return;
    }

    const seq = fileSeq;
    const content = text();
    const changed = version;

    // A paste that inserted nothing, then a save, must not erase the file.
    if (auto && content.length === 0 && baseline.length > 0) {
      setStatus("Autosave paused: the file is empty. Ctrl+S saves anyway.");
      return;
    }

    saving = true;
    setBusy(true);
    try {
      const result = force
        ? await props.fs.forceWrite({
            path: target,
            base: props.base(),
            text: content,
          })
        : await props.fs.write({
            path: target,
            base: props.base(),
            text: content,
            expected: baseline,
          });
      if (seq !== fileSeq) return;

      baseline = content;
      setConflict(false);
      persist();
      // The write made disk and buffer the same text, so a diff on screen now
      // says "no differences" instead of describing the previous state.
      if (compare()) setCompare({ rows: [], added: 0, removed: 0 });
      if (version === changed) {
        setDirty(false);
        cancelAutosave();
        setStatus(auto ? `Autosaved ${stamp()}` : result.message);
      } else {
        setStatus("Unsaved changes…");
        scheduleAutosave();
      }
    } catch (error) {
      if (seq === fileSeq) {
        if (!force && isExternalChange(error)) {
          setConflict(true);
          cancelAutosave();
          setStatus("The file changed on disk. Reload or Overwrite.");
        } else {
          setStatus(`${auto ? "Autosave" : "Save"} failed: ${explain(error)}`);
        }
      }
    } finally {
      saving = false;
      if (seq === fileSeq) setBusy(false);
      if (queued) {
        queued = false;
        scheduleAutosave();
      }
    }
  }

  async function submitPath() {
    const target = pathInput().trim();
    if (!target) return;
    setBusy(true);
    try {
      // `~` and Windows drive rules need the main process; the window has no
      // path module of its own.
      const absolute = await props.fs.resolve({
        path: target,
        base: props.base(),
      });
      props.open(absolute);
    } catch (error) {
      setStatus(`Cannot resolve path: ${explain(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function revealFile() {
    try {
      const opened = await props.fs.reveal({
        path: props.path,
        base: props.base(),
      });
      setStatus(
        opened
          ? "Opened the file manager."
          : "Could not open the file manager.",
      );
    } catch (error) {
      setStatus(`Could not open the file manager: ${explain(error)}`);
    }
  }

  // The one decision a user cannot take back blind: Reload drops the buffer,
  // Overwrite drops the disk. Showing both sides makes it an informed choice.
  async function compareWithDisk() {
    if (!props.path) {
      setStatus("Open a file first.");
      return;
    }
    setBusy(true);
    try {
      const disk = await props.fs.read({
        path: props.path,
        base: props.base(),
      });
      const rows = diffLines(disk.text, text());
      const { added, removed } = counts(rows);
      setCompare({ rows: toDisplay(rows), added, removed });
      setStatus(
        added + removed === 0
          ? "No differences: the disk matches this buffer."
          : `On disk vs this buffer: ${added} added, ${removed} removed.`,
      );
    } catch (error) {
      setCompare(null);
      setStatus(`Could not compare: ${explain(error)}`);
    } finally {
      setBusy(false);
    }
  }

  // Find and replace over the open file. Matches are recomputed from the text
  // every time, so a keystroke in the editor cannot leave a stale span behind.
  const matches = () =>
    findMatches(text(), findQuery(), { caseSensitive: findCase() });

  const matchLabel = () => {
    if (findQuery() === "") return "";
    const list = matches();
    if (list.length === 0) return "No matches";
    return `${Math.min(findAt(), list.length - 1) + 1} of ${list.length}`;
  };

  /** Select a match, and scroll it to the middle of the view. */
  function revealMatch(match: { start: number; end: number }, focus = true) {
    if (!source) return;
    if (focus) source.focus();
    source.setSelection(match.start, match.end);
    source.scrollToRange(match);
  }

  function openFind() {
    // Find only exists in the source view, so opening it there is the least
    // surprising thing to do from a preview or a diff.
    setCompare(null);
    if (view() !== "source") setView("source");
    setFindOpen(true);
    requestAnimationFrame(() => {
      findInput?.focus();
      findInput?.select();
    });
  }

  function closeFind() {
    setFindOpen(false);
    source?.focus();
  }

  /** Typing keeps the caret in the field but previews the first match. */
  function changeQuery(value: string) {
    setFindQuery(value);
    setFindAt(0);
    const first = findMatches(text(), value, { caseSensitive: findCase() })[0];
    if (first) revealMatch(first, false);
  }

  function findStep(backwards = false) {
    const list = matches();
    if (list.length === 0) return;

    const from = source?.selection().start ?? 0;
    const current = matchAt(list, from);
    // Step past the match the caret is in, or inside of, so one press moves one
    // match in either direction.
    const match = stepMatch(
      list,
      current
        ? backwards
          ? current.start
          : current.end
        : backwards
          ? from + 1
          : from,
      backwards,
    );
    if (!match) return;
    setFindAt(Math.max(0, matchIndexAt(list, match.start)));
    revealMatch(match);
  }

  function replaceCurrent() {
    const list = matches();
    if (list.length === 0) {
      setStatus("Nothing to replace.");
      return;
    }
    const from = source?.selection().start ?? 0;
    // `list` is non-empty here; findAt is kept >= 0 wherever it is set.
    const match =
      matchAt(list, from) ?? list[Math.min(findAt(), list.length - 1)]!;
    applyEdit({
      text: text().slice(0, match.start) + findReplace() + text().slice(match.end),
      start: match.start + findReplace().length,
      end: match.start + findReplace().length,
    });
    // The replacement may match the query again; start after it.
    requestAnimationFrame(() => {
      const refreshed = findMatches(text(), findQuery(), {
        caseSensitive: findCase(),
      });
      setFindAt(0);
      const next = stepMatch(refreshed, match.start + findReplace().length);
      if (next) revealMatch(next);
    });
    setStatus("Replaced 1 match.");
  }

  function replaceEvery() {
    const result = replaceAll(text(), findQuery(), findReplace(), {
      caseSensitive: findCase(),
    });
    if (result.count === 0) {
      setStatus("Nothing to replace.");
      return;
    }
    edit(result.text);
    setFindAt(0);
    setStatus(
      `Replaced ${result.count} ${result.count === 1 ? "match" : "matches"}.`,
    );
  }

  /** Apply a pure edit result and put the caret where the edit says it goes. */
  function applyEdit(result: EditResult) {
    edit(result.text);
    requestAnimationFrame(() => {
      source?.focus();
      source?.setSelection(result.start, result.end);
    });
  }

  /**
   * Turn a path that does not exist into a file. This is the only way to create
   * one from the panel; the main process writes it empty and the tab reloads.
   */
  async function createMissing() {
    const target = missing();
    if (!target) return;
    setBusy(true);
    try {
      await props.fs.forceWrite({
        path: target,
        base: props.base(),
        text: "",
      });
      setMissing(null);
      await load(target, props.base(), true);
      setStatus(`Created ${relativeTo(props.base(), target)}.`);
    } catch (error) {
      setStatus(`Could not create the file: ${explain(error)}`);
    } finally {
      setBusy(false);
    }
  }

  /** Write this buffer to another path and move the tab with it. */
  function saveAs() {
    openSaveAsDialog({
      ui: props.ui,
      dialogs: props.dialogs,
      fs: props.fs,
      base: props.base(),
      path: props.path,
      content: text(),
      onSaved: (absolute, written) => {
        // The tab no longer has anything pending for its old path.
        baseline = written;
        setDirty(false);
        setConflict(false);
        cancelAutosave();
        bump();

        if (absolute === props.path) {
          setStatus("Saved.");
          return;
        }

        // Open first, then close: the order that leaves the strip populated
        // if either call fails.
        props.open(absolute);
        props.discard();
        setStatus(`Saved as ${relativeTo(props.base(), absolute)}.`);
      },
    });
  }

  // A clean buffer is re-read so changes made while the tab was closed show up;
  // a dirty one is restored so switching tabs never costs typing.
  onMount(() => {
    // When the coloured layer is showing, the textarea's text is invisible and
    // a normal selection would paint over it. A translucent band keeps both.
    if (document.getElementById("file-editor-painted-style")) return;
    const style = document.createElement("style");
    style.id = "file-editor-painted-style";
    style.textContent =
      ".file-editor-painted::selection { background: rgba(110, 160, 255, 0.35); -webkit-text-fill-color: transparent; }";
    document.head.append(style);
  });

  onMount(() => {
    loadReviewsFor(props.base());
    if (launcher) return;
    const cached = buffers.get(props.path);
    if (cached?.dirty) {
      setText(cached.text);
      baseline = cached.baseline;
      resetHistory(cached.text);
      setDirty(true);
      setStatus("Restored unsaved changes.");
      return;
    }
    void load(props.path, props.base(), true);
  });

  // Closing the panel between a keystroke and the autosave timer must not drop it.
  onCleanup(() => {
    cancelAutosave();
    void flushCurrent();
  });

  const primaryView = () => (isTablePath(props.path) ? "table" : "preview");
  const table = createMemo(() =>
    isTablePath(props.path)
      ? parseTable(text(), delimiterFor(props.path))
      : undefined,
  );
  // Both diagnostics actions read the same block, so a copy and a report can
  // never disagree about what happened.
  const report = () =>
    buildReport({
      file: props.path,
      base: props.base(),
      view: view(),
      state: conflict() ? "conflict" : dirty() ? "dirty" : "clean",
      size: `${text().length} chars`,
      status: status(),
    });

  function addReviewNote() {
    if (!props.path) {
      setStatus("Open a file first.");
      return;
    }
    openReviewNoteDialog({
      ui: props.ui,
      dialogs: props.dialogs,
      base: props.base(),
      path: props.path,
      text: text(),
      selection: source?.selection() ?? { start: 0, end: 0 },
      status: setStatus,
    });
  }

  function exportHtml() {
    if (!props.path) {
      setStatus("Open a file first.");
      return;
    }
    openExportDialog({
      ui: props.ui,
      dialogs: props.dialogs,
      fs: props.fs,
      base: props.base(),
      path: props.path,
      content: text(),
      status: setStatus,
    });
  }

  const menuItems = (): UiMenuEntry[] => [
    { label: "Save file", onSelect: () => void save() },
    {
      label: "Save as…",
      disabled: !props.path,
      onSelect: saveAs,
    },
    {
      label: "Discard changes",
      disabled: !dirty(),
      onSelect: () => void load(props.path, props.base(), true),
    },
    {
      label: "Reload from disk",
      disabled: busy(),
      onSelect: () => void load(props.path, props.base(), true),
    },
    {
      label: "Compare with disk",
      disabled: !props.path || busy(),
      onSelect: () => void compareWithDisk(),
    },
    { type: "separator" },
    {
      label: "Copy relative path",
      onSelect: () => {
        void props.system.copy(relativeTo(props.base(), props.path));
        setStatus("Copied path.");
      },
    },
    {
      // The plugin had no way to answer "what version, on what machine, with
      // what error" without a round trip through the reporter.
      label: "Copy diagnostics",
      onSelect: () => {
        void props.system.copy(report()).then(
          () => setStatus("Copied diagnostics - paste them into the report."),
          () =>
            setStatus("Could not copy diagnostics: the clipboard is blocked."),
        );
      },
    },
    {
      // One step from a failure to a report that carries the diagnostics. The
      // clipboard is the fallback, not the plan: a reporter should not have to
      // find the issue tracker first.
      label: "Report a problem",
      onSelect: () => {
        let url = "";
        try {
          url = composeReport(report()).url;
        } catch {
          // Never let building the link be the failure.
        }
        if (url) {
          try {
            props.system.openExternal(url);
            setStatus("Opened a GitHub issue with the diagnostics filled in.");
            return;
          } catch {
            // A host without a browser: fall through to the clipboard.
          }
        }
        void props.system.copy(report()).then(
          () =>
            setStatus(
              "Could not open the browser; diagnostics copied instead.",
            ),
          () => setStatus("Could not open the browser or the clipboard."),
        );
      },
    },
    {
      label: "Find in file…",
      disabled: !props.path,
      onSelect: openFind,
    },
    {
      label: `Add review note (${reviewCounts(reviewComments()).open} open)…`,
      disabled: !props.path,
      onSelect: addReviewNote,
    },
    {
      label: "Export as HTML…",
      disabled: !props.path || !isMarkdown(props.path) || busy(),
      onSelect: exportHtml,
    },
    { type: "separator" },
    { label: "Docs navigator", onSelect: () => props.openSpecial(DOCS) },
    { label: "Brand preview", onSelect: () => props.openSpecial(BRAND) },
    { label: "Review notes", onSelect: () => props.openSpecial(REVIEW) },
    {
      label: "Browse this folder",
      onSelect: () => props.browseFolder(folderOf(props.path)),
    },    {
      label: "Reveal in file manager",
      onSelect: () => void revealFile(),
    },
    { type: "separator" },
    { label: "Settings…", onSelect: props.openSettings },
  ];


  return (
    <div
      style={{
        display: "flex",
        "flex-direction": "column",
        height: "100%",
        "box-sizing": "border-box",
      }}
    >
      <Show
        when={!launcher}
        fallback={
          <Launcher
            ui={props.ui}
            pathInput={pathInput()}
            setPathInput={setPathInput}
            busy={busy()}
            submitPath={() => void submitPath()}
            open={props.open}
            browseFolder={props.browseFolder}
            openSpecial={props.openSpecial}
            base={props.base}
          />
        }
      >
        <div
          style={{
            display: "flex",
            gap: "8px",
            "align-items": "center",
            padding: "6px 10px",
            "border-bottom":
              "1px solid color-mix(in srgb, currentColor 12%, transparent)",
          }}
        >
          <div
            style={{
              flex: "1",
              "min-width": "0",
              display: "flex",
              "align-items": "center",
              gap: "4px",
              "font-size": "12px",
              "white-space": "nowrap",
              overflow: "hidden",
            }}
          >
            <For each={pathTrail(props.path)}>
              {(crumb, index) => (
                <>
                  <Show when={index() > 0}>
                    <span style={{ opacity: "0.3" }}>›</span>
                  </Show>
                  <Show
                    when={crumb.path !== "" && crumb.path !== props.path}
                    fallback={
                      <span
                        style={{
                          opacity:
                            index() === pathTrail(props.path).length - 1 ? "1" : "0.55",
                          overflow: "hidden",
                          "text-overflow": "ellipsis",
                        }}
                      >
                        {crumb.name}
                      </span>
                    }
                  >
                    <props.ui.Button
                      size="small"
                      variant="ghost-muted"
                      onClick={() => props.browseFolder(crumb.path)}
                    >
                      {crumb.name}
                    </props.ui.Button>
                  </Show>
                </>
              )}
            </For>
          </div>

          <Show when={isMarkdown(props.path) || isTablePath(props.path)}>
            <div style={{ display: "flex", gap: "2px" }}>
              <props.ui.Button
                size="small"
                variant={view() === primaryView() ? "neutral" : "ghost"}
                onClick={() => {
                  setCompare(null);
                  setView(primaryView());
                }}
              >
                {primaryView() === "table" ? "Table" : "Preview"}
              </props.ui.Button>
              <props.ui.Button
                size="small"
                variant={view() === "source" ? "neutral" : "ghost"}
                onClick={() => {
                  setCompare(null);
                  setView("source");
                }}
              >
                Source
              </props.ui.Button>
            </div>
          </Show>

          <Show when={busy()}>
            <props.ui.Loader size="small" />
          </Show>

          <props.ui.Menu label="File actions" items={menuItems()} />
        </div>


        <Show when={missing()}>
          {(path) => (
            <MissingBar
              ui={props.ui}
              base={props.base()}
              missing={path()}
              onCreate={() => void createMissing()}
              onDismiss={() => setMissing(null)}
            />
          )}
        </Show>

        <Show when={findOpen() && view() === "source" && !compare()}>
          <FindBar
            ui={props.ui}
            query={findQuery()}
            replace={findReplace()}
            caseSensitive={findCase()}
            label={matchLabel()}
            setInput={(element) => {
              findInput = element;
            }}
            onQuery={changeQuery}
            onReplace={(value) => setFindReplace(value)}
            onStep={findStep}
            onToggleCase={() => {
              setFindCase((value) => !value);
              // Recompute now: the count and the preview match both depend on
              // the flag, and waiting for the next keystroke looks broken.
              changeQuery(findQuery());
            }}
            onReplaceCurrent={replaceCurrent}
            onReplaceEvery={replaceEvery}
            onClose={closeFind}
          />
        </Show>

        <Show when={conflict()}>
          <ConflictBar
            ui={props.ui}
            busy={busy()}
            onCompare={() => void compareWithDisk()}
            onReload={() => void load(props.path, props.base(), true)}
            onOverwrite={() => void save(false, true)}
          />
        </Show>

        <div
          style={{
            flex: "1",
            display: "flex",
            "min-height": "0",
            position: "relative",
          }}
        >
          <Show when={compare()}>
            {(result) => (
              <DiffView
                ui={props.ui}
                result={result()}
                onClose={() => setCompare(null)}
              />
            )}
          </Show>

          <Show when={!compare() && view() === "source"}>
            <SourceView
              path={props.path}
              text={text()}
              findOpen={findOpen()}
              lineNumbers={lineNumbers()}
              wordWrap={wordWrap()}
              onEdit={edit}
              onApplyEdit={applyEdit}
              onSave={() => void save()}
              onUndo={undo}
              onRedo={redo}
              onOpenFind={openFind}
              onCloseFind={closeFind}
              onStatus={setStatus}
              onReady={(handle) => {
                source = handle;
              }}
            />
          </Show>

          <Show when={!compare() && view() === "preview"}>
            <PreviewView ui={props.ui} text={text()} path={props.path} />
          </Show>

          <Show when={!compare() && view() === "table" && table()}>
            {(result) => <TableView table={result()} />}
          </Show>
        </div>

        <StatusBar ui={props.ui} dirty={dirty()} status={status()} />
      </Show>
    </div>
  );
}
