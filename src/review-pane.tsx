// Review notes tab: line-anchored comments captured from the editor, grouped by
// file, kept in localStorage per workspace, and exportable as a Markdown report
// for an AI agent (copied or written to .opencode/review.md).
import { For, Show, createMemo, createSignal, onMount } from "solid-js";
import type { Dialogs, System, Ui } from "@opencode/plugin/gui";
import type { FsClient } from "./contract";
import { canonicalPath, relativeTo } from "./paths";
import { formatReviewReport, reviewCounts, type ReviewComment } from "./review";
import { deleteReview, loadReviewsFor, resolveReview, reviewComments } from "./review-state";
import { explain } from "./status";

const REPORT_PATH = ".opencode/review.md";

export function ReviewPane(props: {
  ui: Ui;
  fs: FsClient;
  dialogs: Dialogs;
  system: System;
  root: string;
  active: string;
  open: (path: string) => void;
}) {
  const [showResolved, setShowResolved] = createSignal(true);
  const [status, setStatus] = createSignal("");

  onMount(() => loadReviewsFor(props.root));

  const counts = createMemo(() => reviewCounts(reviewComments()));
  const groups = createMemo(() => {
    const map = new Map<string, ReviewComment[]>();
    for (const comment of reviewComments()) {
      if (!showResolved() && comment.resolved) continue;
      const list = map.get(comment.path) ?? [];
      list.push(comment);
      map.set(comment.path, list);
    }
    return [...map.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([path, comments]) => ({
        path,
        comments: comments.slice().sort((a, b) => a.line - b.line),
      }));
  });

  function report(includeResolved: boolean) {
    return formatReviewReport(reviewComments(), {
      root: props.root,
      activePath: props.active,
      generatedAt: new Date().toISOString(),
      includeResolved,
    });
  }

  async function copyReport() {
    if (reviewComments().length === 0) {
      setStatus("No review notes to copy yet.");
      return;
    }
    try {
      await props.system.copy(report(!showResolved() ? false : true));
      setStatus(`Copied review report (${counts().open} open, ${counts().resolved} resolved).`);
    } catch {
      setStatus("Could not copy the report: the clipboard is blocked.");
    }
  }

  async function writeReportNow(content: string) {
    try {
      await props.fs.ensureDir({ path: ".opencode", base: props.root });
      await props.fs.forceWrite({ path: REPORT_PATH, base: props.root, text: content });
      setStatus(`Wrote ${REPORT_PATH} for agents.`);
    } catch (error) {
      setStatus(`Could not write the report: ${explain(error)}`);
    }
  }

  async function writeReport() {
    if (reviewComments().length === 0) {
      setStatus("No review notes to export yet.");
      return;
    }
    const content = report(true);
    let exists = false;
    try {
      exists = await props.fs.exists({ path: REPORT_PATH, base: props.root });
    } catch {
      exists = false;
    }
    if (!exists) {
      await writeReportNow(content);
      return;
    }
    props.dialogs.open((dialog) => (
      <props.ui.Dialog
        title="Replace review report?"
        description={`${REPORT_PATH} already exists. Replacing it updates what agents read.`}
        footer={
          <>
            <props.ui.Button onClick={() => dialog.close()}>Cancel</props.ui.Button>
            <props.ui.Button
              variant="contrast"
              onClick={() => {
                dialog.close();
                void writeReportNow(content);
              }}
            >
              Replace
            </props.ui.Button>
          </>
        }
      >
        <div style={{ "font-size": "12px", opacity: "0.75" }}>
          {counts().open} open and {counts().resolved} resolved notes will be included.
        </div>
      </props.ui.Dialog>
    ));
  }

  return (
    <div
      style={{
        display: "flex",
        "flex-direction": "column",
        height: "100%",
        "min-height": "0",
        "box-sizing": "border-box",
      }}
    >
      <div
        style={{
          display: "flex",
          gap: "6px",
          "align-items": "center",
          padding: "6px 10px",
          "border-bottom":
            "1px solid color-mix(in srgb, currentColor 12%, transparent)",
          "flex-wrap": "wrap",
          "font-size": "12px",
        }}
      >
        <span style={{ flex: "1", "min-width": "120px" }}>
          <span style={{ "font-weight": "600" }}>{counts().open} open</span>
          <span style={{ opacity: "0.5" }}> · {counts().resolved} resolved</span>
        </span>
        <props.ui.Button
          size="small"
          variant={showResolved() ? "neutral" : "ghost"}
          onClick={() => setShowResolved((value) => !value)}
        >
          Show resolved
        </props.ui.Button>
        <props.ui.Button size="small" variant="ghost" onClick={() => void copyReport()}>
          Copy for agent
        </props.ui.Button>
        <props.ui.Button size="small" variant="ghost" onClick={() => void writeReport()}>
          Write report
        </props.ui.Button>
      </div>

      <div
        style={{
          flex: "1",
          "min-height": "0",
          "overflow-y": "auto",
          padding: "8px 10px",
          display: "flex",
          "flex-direction": "column",
          gap: "12px",
        }}
      >
        <Show
          when={groups().length > 0}
          fallback={
            <div
              style={{
                padding: "24px 12px",
                "text-align": "center",
                opacity: "0.65",
                "font-size": "12px",
                "line-height": "1.6",
              }}
            >
              No review notes yet.
              <br />
              Select text (or place the caret on a line) in the source view, then
              use the file menu → <b>Add review note…</b>
            </div>
          }
        >
          <For each={groups()}>
            {(group) => (
              <section>
                <button
                  type="button"
                  onClick={() => props.open(canonicalPath(group.path, props.root))}
                  title={group.path}
                  style={{
                    display: "block",
                    width: "100%",
                    border: "none",
                    background: "transparent",
                    color: "inherit",
                    cursor: "pointer",
                    "text-align": "left",
                    padding: "2px 0 6px",
                    font: "inherit",
                    "font-size": "12px",
                    "font-weight": "600",
                    opacity: "0.8",
                    overflow: "hidden",
                    "text-overflow": "ellipsis",
                    "white-space": "nowrap",
                  }}
                >
                  {relativeTo(props.root, group.path)} · {group.comments.length}
                </button>
                <div style={{ display: "flex", "flex-direction": "column", gap: "6px" }}>
                  <For each={group.comments}>
                    {(comment) => (
                      <div
                        style={{
                          border:
                            "1px solid color-mix(in srgb, currentColor 12%, transparent)",
                          "border-radius": "8px",
                          padding: "8px 10px",
                          opacity: comment.resolved ? "0.55" : undefined,
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            gap: "6px",
                            "align-items": "center",
                            "font-size": "11px",
                            opacity: "0.65",
                            "margin-bottom": "4px",
                          }}
                        >
                          <span style={{ flex: "1", "min-width": "0" }}>
                            line {comment.line}
                            {comment.endLine && comment.endLine > comment.line
                              ? `–${comment.endLine}`
                              : ""}
                            {comment.resolved ? " · resolved" : ""}
                          </span>
                          <props.ui.Button
                            size="small"
                            variant="ghost-muted"
                            onClick={() =>
                              resolveReview(props.root, comment.id, !comment.resolved)
                            }
                          >
                            {comment.resolved ? "Reopen" : "Resolve"}
                          </props.ui.Button>
                          <props.ui.IconButton
                            icon="trash"
                            label="Delete review note"
                            size="small"
                            onClick={() => deleteReview(props.root, comment.id)}
                          />
                        </div>
                        <Show when={comment.quote}>
                          <blockquote
                            style={{
                              margin: "0 0 6px",
                              padding: "2px 0 2px 8px",
                              "border-left":
                                "3px solid color-mix(in srgb, currentColor 22%, transparent)",
                              "font-family": "var(--font-mono, ui-monospace, monospace)",
                              "font-size": "11px",
                              opacity: "0.75",
                              "white-space": "pre-wrap",
                              "overflow-wrap": "anywhere",
                            }}
                          >
                            {comment.quote}
                          </blockquote>
                        </Show>
                        <div style={{ "font-size": "12.5px", "white-space": "pre-wrap" }}>
                          {comment.note}
                        </div>
                      </div>
                    )}
                  </For>
                </div>
              </section>
            )}
          </For>
        </Show>
      </div>

      <Show when={status()}>
        <div
          style={{
            padding: "4px 10px",
            "font-size": "11.5px",
            opacity: "0.6",
            "border-top":
              "1px solid color-mix(in srgb, currentColor 10%, transparent)",
          }}
        >
          {status()}
        </div>
      </Show>
    </div>
  );
}
