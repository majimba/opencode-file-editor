// Host dialogs launched from the editor menu: Save as, Add review note, and
// Export HTML. Keeping them here gives the editor file headroom and keeps each
// dialog's confirm/overwrite behaviour in one readable place.
import { Show, createSignal } from "solid-js";
import type { Dialogs, Ui } from "@opencode/plugin/gui";
import { BRAND_CANDIDATES, parseBrandJson } from "./brand";
import type { FsClient } from "./contract";
import { docTitle } from "./docs";
import { KeyCapture } from "./enter-catcher";
import { renderStandaloneHtml, suggestExportPath } from "./export";
import { basenameOf, isMarkdown } from "./links";
import { relativeTo } from "./paths";
import { lineSelection, reviewCounts } from "./review";
import { addReview, reviewComments } from "./review-state";
import { explain } from "./status";

export function openSaveAsDialog(opts: {
  ui: Ui;
  dialogs: Dialogs;
  fs: FsClient;
  base: string;
  path: string;
  content: string;
  onSaved: (absolute: string, content: string) => void;
}) {
  const { ui, dialogs, fs, base, path, content } = opts;
  dialogs.open((dialog) => {
    const [target, setTarget] = createSignal(path);
    const [message, setMessage] = createSignal("");
    const [confirmed, setConfirmed] = createSignal(false);
    const write = async () => {
      const value = target().trim();
      if (!value) {
        setMessage("Enter a path.");
        return;
      }
      try {
        const absolute = await fs.resolve({ path: value, base });

        // Writing over another file is a real Save As, but it must not happen
        // because someone typed the wrong name.
        if (
          absolute !== path &&
          !confirmed() &&
          (await fs.exists({ path: absolute, base }))
        ) {
          setMessage("That file already exists. Save again to replace it.");
          setConfirmed(true);
          return;
        }

        await fs.forceWrite({ path: absolute, base, text: content });
        dialog.close();
        opts.onSaved(absolute, content);
      } catch (error) {
        setMessage(`Could not write: ${explain(error)}`);
      }
    };

    return (
      <ui.Dialog
        title="Save as"
        description="Writes this buffer to another file and moves the tab there."
        footer={
          <>
            <ui.Button onClick={() => dialog.close()}>Cancel</ui.Button>
            <ui.Button variant="contrast" onClick={() => void write()}>
              Save
            </ui.Button>
          </>
        }
      >
        <KeyCapture onEnter={() => void write()}>
          <ui.TextInput
            label="New file path"
            value={target()}
            onInput={setTarget}
            autofocus
          />
        </KeyCapture>
        <Show when={message()}>
          <div style={{ "font-size": "11.5px", opacity: "0.7" }}>{message()}</div>
        </Show>
      </ui.Dialog>
    );
  });
}

export function openReviewNoteDialog(opts: {
  ui: Ui;
  dialogs: Dialogs;
  base: string;
  path: string;
  text: string;
  selection: { start: number; end: number };
  status: (message: string) => void;
}) {
  const { ui, dialogs, base, path, text, selection, status } = opts;
  const picked = lineSelection(text, selection.start, selection.end);
  const quote =
    picked.quote ||
    (text.split("\n")[Math.max(0, picked.line - 1)]?.trim() ?? "").slice(0, 500);
  const where = `${relativeTo(base, path)}:${picked.line}${picked.endLine > picked.line ? `-${picked.endLine}` : ""}`;

  dialogs.open((dialog) => {
    const [note, setNote] = createSignal("");
    const [message, setMessage] = createSignal("");
    const save = () => {
      try {
        const comment = addReview(base, {
          path,
          line: picked.line,
          endLine: picked.endLine > picked.line ? picked.endLine : undefined,
          quote: quote || "(no selection)",
          note: note(),
        });
        dialog.close();
        status(
          `Added review note at line ${comment.line} · ${reviewCounts(reviewComments()).open} open.`,
        );
      } catch (error) {
        setMessage(explain(error));
      }
    };
    return (
      <ui.Dialog
        title="Add review note"
        description={where}
        footer={
          <>
            <ui.Button onClick={() => dialog.close()}>Cancel</ui.Button>
            <ui.Button variant="contrast" onClick={() => save()}>
              Add note
            </ui.Button>
          </>
        }
      >
        <Show when={quote}>
          <div
            style={{
              padding: "6px 8px",
              "border-left":
                "3px solid color-mix(in srgb, currentColor 25%, transparent)",
              opacity: "0.75",
              "font-size": "12px",
              "white-space": "pre-wrap",
              "max-height": "120px",
              overflow: "auto",
            }}
          >
            {quote}
          </div>
        </Show>
        <KeyCapture onEnter={() => save()}>
          <ui.TextInput
            label="Review note"
            value={note()}
            onInput={setNote}
            placeholder="What should change?"
            autofocus
          />
        </KeyCapture>
        <Show when={message()}>
          <div style={{ "font-size": "11.5px", opacity: "0.7" }}>{message()}</div>
        </Show>
      </ui.Dialog>
    );
  });
}

export function openExportDialog(opts: {
  ui: Ui;
  dialogs: Dialogs;
  fs: FsClient;
  base: string;
  path: string;
  content: string;
  status: (message: string) => void;
}) {
  const { ui, dialogs, fs, base, path, content, status } = opts;
  if (!isMarkdown(path)) {
    status("HTML export is for Markdown files. Save as… exports other text.");
    return;
  }
  dialogs.open((dialog) => {
    const [target, setTarget] = createSignal(suggestExportPath(path, ".html"));
    const [message, setMessage] = createSignal("");
    const [confirmed, setConfirmed] = createSignal(false);
    const run = async () => {
      const value = target().trim();
      if (!value) {
        setMessage("Enter an export path.");
        return;
      }
      try {
        const absolute = await fs.resolve({ path: value, base });
        if (!confirmed() && (await fs.exists({ path: absolute, base }))) {
          setMessage("That file already exists. Export again to replace it.");
          setConfirmed(true);
          return;
        }
        let brand;
        try {
          const brandPath = await fs.findFile({
            root: base,
            candidates: [...BRAND_CANDIDATES],
          });
          if (brandPath) {
            const read = await fs.read({ path: brandPath, base });
            brand = parseBrandJson(read.text).kit;
          }
        } catch {
          // A missing brand kit still exports a clean default document.
        }
        const html = renderStandaloneHtml(content, {
          title: docTitle(content, basenameOf(path)),
          brand,
          sourcePath: path,
          toc: true,
        });
        await fs.forceWrite({ path: absolute, base, text: html });
        dialog.close();
        status(`Exported ${relativeTo(base, absolute)}.`);
      } catch (error) {
        setMessage(`Could not export: ${explain(error)}`);
      }
    };
    return (
      <ui.Dialog
        title="Export HTML"
        description="Writes a standalone, brand-styled HTML copy next to the document."
        footer={
          <>
            <ui.Button onClick={() => dialog.close()}>Cancel</ui.Button>
            <ui.Button variant="contrast" onClick={() => void run()}>
              Export
            </ui.Button>
          </>
        }
      >
        <KeyCapture onEnter={() => void run()}>
          <ui.TextInput
            label="Export path"
            value={target()}
            onInput={setTarget}
            autofocus
          />
        </KeyCapture>
        <Show when={message()}>
          <div style={{ "font-size": "11.5px", opacity: "0.7" }}>{message()}</div>
        </Show>
      </ui.Dialog>
    );
  });
}
