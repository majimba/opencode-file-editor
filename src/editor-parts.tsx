// Presentational strips and views used by the editor. State, saving and
// conflict decisions stay in editor.tsx; these render what they are handed.
import { For, Show, createMemo } from "solid-js";
import type { Ui } from "@opencode/plugin/gui";
import { MAX_DISPLAY, type DiffLine } from "./diff";
import { outlineMarkdown, rewriteMarkdownForPreview } from "./markdown";
import { KeyCapture } from "./enter-catcher";
import { relativeTo } from "./paths";
import { crumbTrail, type Table } from "./view";

/** Truncated breadcrumb segments for the editor header (keeps the ends). */
export function pathTrail(path: string) {
  const all = crumbTrail(path);
  if (all.length <= 4) return all;
  return [
    all[0]!,
    all[1]!,
    { name: "…", path: "" },
    all[all.length - 2]!,
    all[all.length - 1]!,
  ];
}

export function MissingBar(props: {
  ui: Ui;
  base: string;
  missing: string;
  onCreate: () => void;
  onDismiss: () => void;
}) {
  return (
<div
  style={{
    display: "flex",
    gap: "8px",
    "align-items": "center",
    padding: "8px 10px",
    "border-bottom":
      "1px solid color-mix(in srgb, currentColor 20%, transparent)",
    background: "color-mix(in srgb, currentColor 6%, transparent)",
    "font-size": "12px",
  }}
>
  <props.ui.Icon name="file-document" size="small" />
  <span
    style={{
      flex: "1",
      "min-width": "0",
      overflow: "hidden",
      "text-overflow": "ellipsis",
      "white-space": "nowrap",
    }}
  >
    No file at {relativeTo(props.base, props.missing)}. Create it?
  </span>
  <props.ui.Button
    size="small"
    variant="ghost"
    onClick={() => props.onCreate()}
  >
    Create file
  </props.ui.Button>
  <props.ui.Button
    size="small"
    variant="ghost-muted"
    onClick={() => props.onDismiss()}
  >
    Dismiss
  </props.ui.Button>
</div>
  );
}

export function ConflictBar(props: {
  ui: Ui;
  busy: boolean;
  onCompare: () => void;
  onReload: () => void;
  onOverwrite: () => void;
}) {
  return (
<div
  style={{
    display: "flex",
    gap: "8px",
    "align-items": "center",
    padding: "8px 10px",
    "border-bottom":
      "1px solid color-mix(in srgb, currentColor 20%, transparent)",
    background: "color-mix(in srgb, currentColor 6%, transparent)",
    "font-size": "12px",
  }}
>
  <props.ui.Icon name="warning" size="small" />
  <span style={{ flex: "1" }}>
    Changed on disk since you opened it.
  </span>
  <props.ui.Button
    size="small"
    variant="ghost"
    disabled={props.busy}
    onClick={() => props.onCompare()}
  >
    Compare
  </props.ui.Button>
  <props.ui.Button
    size="small"
    variant="ghost"
    onClick={() => props.onReload()}
  >
    Reload
  </props.ui.Button>
  <props.ui.Button
    size="small"
    variant="danger"
    onClick={() => props.onOverwrite()}
  >
    Overwrite
  </props.ui.Button>
</div>
  );
}

export function FindBar(props: {
  ui: Ui;
  query: string;
  replace: string;
  caseSensitive: boolean;
  label: string;
  setInput: (element: HTMLInputElement | undefined) => void;
  onQuery: (value: string) => void;
  onReplace: (value: string) => void;
  onStep: (backwards: boolean) => void;
  onToggleCase: () => void;
  onReplaceCurrent: () => void;
  onReplaceEvery: () => void;
  onClose: () => void;
}) {
  const fieldStyle = {
    flex: "1",
    "min-width": "90px",
    padding: "3px 8px",
    border: "1px solid color-mix(in srgb, currentColor 20%, transparent)",
    "border-radius": "6px",
    background: "transparent",
    color: "inherit",
    outline: "none",
    font: "inherit",
  } as const;
  return (
    <div
      style={{
        display: "flex",
        gap: "6px",
        "align-items": "center",
        "flex-wrap": "wrap",
        padding: "6px 10px",
        "border-bottom":
          "1px solid color-mix(in srgb, currentColor 12%, transparent)",
        "font-size": "12px",
      }}
    >
      <input
        ref={(element) => props.setInput(element)}
        value={props.query}
        aria-label="Find in this file"
        placeholder="Find"
        onInput={(event) => props.onQuery(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            props.onClose();
            return;
          }
          if (event.key === "Enter") {
            event.preventDefault();
            props.onStep(event.shiftKey);
          }
        }}
        style={fieldStyle}
      />
      <span
        style={{
          opacity: "0.55",
          "font-size": "11px",
          "min-width": "54px",
          "font-variant-numeric": "tabular-nums",
        }}
      >
        {props.label}
      </span>
      <props.ui.IconButton
        icon="arrow-left"
        label="Previous match"
        size="small"
        onClick={() => props.onStep(true)}
      />
      <props.ui.IconButton
        icon="arrow-right"
        label="Next match"
        size="small"
        onClick={() => props.onStep(false)}
      />
      <props.ui.Button
        size="small"
        variant={props.caseSensitive ? "neutral" : "ghost"}
        onClick={props.onToggleCase}
      >
        Aa
      </props.ui.Button>
      <KeyCapture onEnter={() => props.onReplaceCurrent()}>
        <input
          value={props.replace}
          aria-label="Replace with"
          placeholder="Replace with"
          onInput={(event) => props.onReplace(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              props.onClose();
            }
          }}
          style={fieldStyle}
        />
      </KeyCapture>
      <props.ui.Button size="small" variant="ghost" onClick={props.onReplaceCurrent}>
        Replace
      </props.ui.Button>
      <props.ui.Button size="small" variant="ghost" onClick={props.onReplaceEvery}>
        All
      </props.ui.Button>
      <props.ui.IconButton
        icon="close"
        label="Close find"
        size="small"
        onClick={props.onClose}
      />
    </div>
  );
}

export function DiffView(props: {
  ui: Ui;
  result: { rows: DiffLine[]; added: number; removed: number };
  onClose: () => void;
}) {
  const result = () => props.result;
  return (
    <div
    style={{
      flex: "1",
      "min-width": "0",
      "min-height": "0",
      display: "flex",
      "flex-direction": "column",
    }}
  >
    <div
      style={{
        display: "flex",
        gap: "8px",
        "align-items": "center",
        padding: "4px 10px",
        "border-bottom":
          "1px solid color-mix(in srgb, currentColor 12%, transparent)",
        "font-size": "11.5px",
      }}
    >
      <span style={{ flex: "1", "min-width": "0" }}>
        <span style={{ opacity: "0.6" }}>On disk → buffer:</span>{" "}
        <span style={{ color: "var(--color-success, #3fb950)" }}>
          +{result().added}
        </span>{" "}
        <span style={{ color: "var(--color-danger, #f85149)" }}>
          −{result().removed}
        </span>
      </span>
      <props.ui.Button
        size="small"
        variant="ghost"
        onClick={() => props.onClose()}
      >
        Close
      </props.ui.Button>
    </div>

    <Show
      when={result().added + result().removed > 0}
      fallback={
        <div
          style={{
            padding: "10px 12px",
            "font-size": "12px",
            opacity: "0.7",
          }}
        >
          No differences: the file on disk matches this buffer.
        </div>
      }
    >
      <div
        style={{
          flex: "1",
          "min-height": "0",
          overflow: "auto",
          "font-family":
            "var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace)",
          "font-size": "12.5px",
          "line-height": "1.65",
        }}
      >
        <For each={result().rows.slice(0, MAX_DISPLAY)}>
          {(row) =>
            row.kind === "gap" ? (
              <div
                style={{
                  padding: "1px 10px",
                  "font-size": "11px",
                  opacity: "0.45",
                  "border-top":
                    "1px solid color-mix(in srgb, currentColor 8%, transparent)",
                  "border-bottom":
                    "1px solid color-mix(in srgb, currentColor 8%, transparent)",
                }}
              >
                ⋯ {row.count} unchanged line
                {row.count === 1 ? "" : "s"}
              </div>
            ) : (
              <div
                style={{
                  display: "flex",
                  "min-width": "fit-content",
                  background:
                    row.kind === "added"
                      ? "color-mix(in srgb, var(--color-success, #3fb950) 14%, transparent)"
                      : row.kind === "removed"
                        ? "color-mix(in srgb, var(--color-danger, #f85149) 14%, transparent)"
                        : undefined,
                }}
              >
                <span
                  style={{
                    width: "46px",
                    "flex-shrink": "0",
                    "text-align": "right",
                    padding: "0 6px",
                    opacity: "0.35",
                    "user-select": "none",
                    "font-variant-numeric": "tabular-nums",
                  }}
                >
                  {row.oldNo ?? ""}
                </span>
                <span
                  style={{
                    width: "46px",
                    "flex-shrink": "0",
                    "text-align": "right",
                    padding: "0 6px",
                    opacity: "0.35",
                    "user-select": "none",
                    "font-variant-numeric": "tabular-nums",
                  }}
                >
                  {row.newNo ?? ""}
                </span>
                <span
                  style={{
                    width: "18px",
                    "flex-shrink": "0",
                    "text-align": "center",
                    "user-select": "none",
                    opacity: "0.7",
                  }}
                >
                  {row.kind === "added"
                    ? "+"
                    : row.kind === "removed"
                      ? "-"
                      : ""}
                </span>
                <span
                  style={{
                    "white-space": "pre",
                    "padding-right": "12px",
                  }}
                >
                  {row.text === "" ? " " : row.text}
                </span>
              </div>
            )
          }
        </For>
        <Show when={result().rows.length > MAX_DISPLAY}>
          <div
            style={{
              padding: "6px 10px",
              "font-size": "11px",
              opacity: "0.6",
            }}
          >
            Showing the first {MAX_DISPLAY} rows. Use Copy
            diagnostics if the report needs the rest.
          </div>
        </Show>
      </div>
    </Show>
  </div>
  );
}

export function TableView(props: { table: Table }) {
  const cell = {
    padding: "4px 10px",
    "border-bottom":
      "1px solid color-mix(in srgb, currentColor 10%, transparent)",
    "white-space": "nowrap" as const,
  };
  const head = {
    ...cell,
    "text-align": "left" as const,
    "font-weight": "600" as const,
    "font-size": "11.5px",
    "letter-spacing": "0.02em",
    "border-bottom":
      "1px solid color-mix(in srgb, currentColor 20%, transparent)",
  };
  const num = {
    ...cell,
    width: "1%",
    "text-align": "right" as const,
    opacity: "0.45",
    "font-variant-numeric": "tabular-nums" as const,
  };
  return (
    <div style={{ flex: "1", "min-height": "0", overflow: "auto" }}>
      <table
        style={{
          "border-collapse": "collapse",
          width: "100%",
          "font-size": "12.5px",
        }}
      >
        <thead>
          <tr>
            <th style={num}>#</th>
            <For each={props.table.header}>
              {(value) => <th style={head}>{value}</th>}
            </For>
          </tr>
        </thead>
        <tbody>
          <For each={props.table.rows}>
            {(row, index) => (
              <tr
                style={{
                  background:
                    index() % 2 === 0
                      ? undefined
                      : "color-mix(in srgb, currentColor 3%, transparent)",
                }}
              >
                <td style={num}>{index() + 1}</td>
                <For each={row}>
                  {(value) => <td style={cell}>{value}</td>}
                </For>
              </tr>
            )}
          </For>
        </tbody>
      </table>
      <Show when={props.table.truncated}>
        <div
          style={{
            padding: "8px 10px",
            "font-size": "11.5px",
            opacity: "0.6",
          }}
        >
          Showing the first {props.table.rows.length} rows.
        </div>
      </Show>
    </div>
  );
}

export function PreviewView(props: {
  ui: Ui;
  text: string;
  path: string;
}) {
  let scroller: HTMLDivElement | undefined;
  // Relative links and [[wiki links]] are rewritten to absolute file/wiki URLs
  // before the host's Markdown renderer sees them: the host resolves relative
  // hrefs against the session workspace, not against this document's folder.
  const rendered = createMemo(() =>
    rewriteMarkdownForPreview(props.text, props.path),
  );
  const outline = createMemo(() =>
    outlineMarkdown(props.text).filter((heading) => heading.level <= 4),
  );

  function jump(index: number) {
    if (!scroller) return;
    const headings = scroller.querySelectorAll("h1,h2,h3,h4");
    headings[index]?.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  return (
    <div
      style={{
        flex: "1",
        "min-width": "0",
        "min-height": "0",
        display: "flex",
        "flex-direction": "row-reverse",
      }}
    >
      <Show when={outline().length > 1}>
        <aside
          aria-label="Document outline"
          style={{
            width: "176px",
            "flex-shrink": "0",
            "overflow-y": "auto",
            padding: "10px 8px",
            "border-left":
              "1px solid color-mix(in srgb, currentColor 10%, transparent)",
            "font-size": "11.5px",
          }}
        >
          <div
            style={{
              "text-transform": "uppercase",
              "letter-spacing": "0.06em",
              opacity: "0.45",
              "font-size": "10.5px",
              margin: "0 0 6px 4px",
            }}
          >
            On this page
          </div>
          <For each={outline()}>
            {(heading, index) => (
              <button
                type="button"
                onClick={() => jump(index())}
                style={{
                  display: "block",
                  width: "100%",
                  border: "none",
                  background: "transparent",
                  color: "inherit",
                  cursor: "pointer",
                  "text-align": "left",
                  padding: "3px 4px",
                  "border-radius": "5px",
                  opacity: heading.level <= 2 ? "0.85" : "0.62",
                  "padding-left": `${4 + (heading.level - 1) * 10}px`,
                  overflow: "hidden",
                  "text-overflow": "ellipsis",
                  "white-space": "nowrap",
                  font: "inherit",
                }}
                title={heading.text}
              >
                {heading.text}
              </button>
            )}
          </For>
        </aside>
      </Show>
      <div
        ref={(element) => (scroller = element)}
        style={{
          flex: "1",
          "min-width": "0",
          "min-height": "0",
          "overflow-y": "auto",
          padding: "10px 12px",
        }}
      >
        {props.ui.Markdown({ text: rendered() })}
      </div>
    </div>
  );
}

export function StatusBar(props: {
  ui: Ui;
  dirty: boolean;
  status: string;
}) {
  return (
    <Show when={props.status}>
      <div
        style={{
          display: "flex",
          gap: "6px",
          "align-items": "center",
          padding: "4px 10px",
          "border-top":
            "1px solid color-mix(in srgb, currentColor 10%, transparent)",
          "font-size": "11.5px",
          opacity: "0.6",
        }}
      >
        <Show when={props.dirty}>
          <span style={{ color: "var(--color-warning, #d19a3f)" }}>●</span>
        </Show>
        <span
          style={{
            overflow: "hidden",
            "text-overflow": "ellipsis",
            "white-space": "nowrap",
          }}
        >
          {props.status}
        </span>
      </div>
    </Show>
  );
}
