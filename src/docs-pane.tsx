// Docs navigator tab: lists workspace Markdown, filters it, opens files, writes
// .opencode/docs-index.md, and copies an agent brief (index + active doc) so an
// AI agent can pick up the workspace docs without guessing paths.
import { For, Show, createMemo, createSignal, onMount } from "solid-js";
import type { Dialogs, System, Ui } from "@opencode/plugin/gui";
import type { FsClient } from "./contract";
import { buildDocsIndex, docNeighbors, filterDocs, renderAgentBrief } from "./docs";
import type { ScannedDoc } from "./fs-core";
import { basenameOf } from "./links";
import { canonicalPath, relativeTo } from "./paths";
import { explain } from "./status";

const INDEX_PATH = ".opencode/docs-index.md";

export function DocsPane(props: {
  ui: Ui;
  fs: FsClient;
  dialogs: Dialogs;
  system: System;
  root: string;
  active: string;
  open: (path: string) => void;
}) {
  const [docs, setDocs] = createSignal<readonly ScannedDoc[]>([]);
  const [query, setQuery] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [status, setStatus] = createSignal("");

  const shown = createMemo(() => filterDocs(docs(), query()));
  const activeRelative = () =>
    props.active ? relativeTo(props.root, props.active).replace(/\\/g, "/") : "";
  const neighbors = createMemo(() =>
    docNeighbors(
      docs().map((doc) => doc.path),
      activeRelative(),
    ),
  );

  async function load() {
    setBusy(true);
    try {
      const list = await props.fs.scanDocs({ root: props.root });
      setDocs(list);
      setStatus(`${list.length} Markdown ${list.length === 1 ? "doc" : "docs"} in this workspace.`);
    } catch (error) {
      setStatus(`Could not scan docs: ${explain(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function writeIndexNow(content: string) {
    try {
      await props.fs.ensureDir({ path: ".opencode", base: props.root });
      await props.fs.forceWrite({
        path: INDEX_PATH,
        base: props.root,
        text: content,
      });
      setStatus(`Wrote ${INDEX_PATH} for agents.`);
    } catch (error) {
      setStatus(`Could not write docs index: ${explain(error)}`);
    }
  }

  async function writeIndex() {
    if (docs().length === 0) {
      setStatus("No Markdown docs to index yet.");
      return;
    }
    const content = buildDocsIndex(
      docs().map((doc) => ({
        path: doc.path,
        title: doc.title,
        headings: doc.headings,
      })),
      { indexDirectory: ".opencode" },
    );
    let exists = false;
    try {
      exists = await props.fs.exists({ path: INDEX_PATH, base: props.root });
    } catch {
      exists = false;
    }
    if (!exists) {
      await writeIndexNow(content);
      return;
    }
    props.dialogs.open((dialog) => (
      <props.ui.Dialog
        title="Replace docs index?"
        description={`${INDEX_PATH} already exists. Replacing it updates the map agents read.`}
        footer={
          <>
            <props.ui.Button onClick={() => dialog.close()}>Cancel</props.ui.Button>
            <props.ui.Button
              variant="contrast"
              onClick={() => {
                dialog.close();
                void writeIndexNow(content);
              }}
            >
              Replace
            </props.ui.Button>
          </>
        }
      >
        <div style={{ "font-size": "12px", opacity: "0.75" }}>
          {docs().length} docs will be linked from the new index.
        </div>
      </props.ui.Dialog>
    ));
  }

  async function copyAgentBrief() {
    const docsList = docs();
    if (docsList.length === 0) {
      setStatus("No docs to copy yet. Refresh the scan first.");
      return;
    }
    let active: { path: string; text: string } | undefined;
    if (props.active && /\.(md|markdown|mdown|mdx)$/i.test(props.active)) {
      try {
        const read = await props.fs.read({ path: props.active, base: props.root });
        active = { path: activeRelative(), text: read.text };
      } catch {
        // The brief still carries the index when the active file cannot be read.
      }
    }
    const brief = renderAgentBrief({
      root: props.root,
      docs: docsList.map((doc) => ({
        path: doc.path,
        title: doc.title,
        headings: doc.headings,
      })),
      active,
      generatedAt: new Date().toISOString(),
    });
    try {
      await props.system.copy(brief);
      setStatus(
        active
          ? `Copied docs brief with ${basenameOf(active.path)} for an agent.`
          : `Copied docs brief (${docsList.length} docs) for an agent.`,
      );
    } catch {
      setStatus("Could not copy the docs brief: the clipboard is blocked.");
    }
  }

  onMount(() => void load());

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
        }}
      >
        <div style={{ flex: "1", "min-width": "160px" }}>
          <props.ui.TextInput
            label="Filter docs"
            value={query()}
            onInput={setQuery}
            placeholder="Filter docs by title or path"
            type="search"
            class="w-full"
          />
        </div>
        <props.ui.IconButton
          icon="outline-rotate-clockwise"
          label="Rescan workspace docs"
          size="small"
          busy={busy()}
          onClick={() => void load()}
        />
        <props.ui.Button size="small" variant="ghost" onClick={() => void writeIndex()}>
          Write index
        </props.ui.Button>
        <props.ui.Button size="small" variant="ghost" onClick={() => void copyAgentBrief()}>
          Copy agent brief
        </props.ui.Button>
      </div>

      <Show when={neighbors().previous || neighbors().next}>
        <div
          style={{
            display: "flex",
            gap: "6px",
            "align-items": "center",
            padding: "4px 10px",
            "border-bottom":
              "1px solid color-mix(in srgb, currentColor 8%, transparent)",
            "font-size": "11.5px",
          }}
        >
          <props.ui.Button
            size="small"
            variant="ghost-muted"
            disabled={!neighbors().previous}
            onClick={() => {
              const target = neighbors().previous;
              if (target) props.open(canonicalPath(target, props.root));
            }}
          >
            ← Previous doc
          </props.ui.Button>
          <span style={{ flex: "1" }} />
          <props.ui.Button
            size="small"
            variant="ghost-muted"
            disabled={!neighbors().next}
            onClick={() => {
              const target = neighbors().next;
              if (target) props.open(canonicalPath(target, props.root));
            }}
          >
            Next doc →
          </props.ui.Button>
        </div>
      </Show>

      <div
        style={{
          flex: "1",
          "min-height": "0",
          "overflow-y": "auto",
          padding: "6px 8px",
        }}
      >
        <Show
          when={shown().length > 0}
          fallback={
            <div style={{ padding: "14px 6px", "font-size": "12px", opacity: "0.65" }}>
              {busy()
                ? "Scanning Markdown docs…"
                : docs().length === 0
                  ? "No Markdown docs in this workspace yet. Add a README.md or docs/*.md."
                  : `No docs match “${query().trim()}”.`}
            </div>
          }
        >
          <For each={shown()}>
            {(doc) => {
              const absolute = () => canonicalPath(doc.path, props.root);
              const selected = () =>
                activeRelative() === doc.path.replace(/\\/g, "/");
              return (
                <button
                  type="button"
                  onClick={() => props.open(absolute())}
                  style={{
                    display: "flex",
                    "flex-direction": "column",
                    gap: "2px",
                    width: "100%",
                    border: "none",
                    cursor: "pointer",
                    "text-align": "left",
                    padding: "7px 8px",
                    "border-radius": "7px",
                    background: selected()
                      ? "color-mix(in srgb, currentColor 9%, transparent)"
                      : "transparent",
                    color: "inherit",
                    font: "inherit",
                  }}
                >
                  <span
                    style={{
                      display: "flex",
                      gap: "8px",
                      "align-items": "baseline",
                      "min-width": "0",
                    }}
                  >
                    <span
                      style={{
                        "font-size": "12.5px",
                        "font-weight": "600",
                        overflow: "hidden",
                        "text-overflow": "ellipsis",
                        "white-space": "nowrap",
                      }}
                    >
                      {doc.title}
                    </span>
                    <span
                      style={{
                        flex: "1",
                        "min-width": "0",
                        "font-size": "10.5px",
                        opacity: "0.45",
                        "text-align": "right",
                        overflow: "hidden",
                        "text-overflow": "ellipsis",
                        "white-space": "nowrap",
                      }}
                    >
                      {doc.path}
                    </span>
                  </span>
                  <span
                    style={{
                      "font-size": "11px",
                      opacity: "0.5",
                      overflow: "hidden",
                      "text-overflow": "ellipsis",
                      "white-space": "nowrap",
                    }}
                  >
                    {doc.headings.length > 0
                      ? doc.headings
                          .slice(0, 4)
                          .map((heading) => heading.text)
                          .join(" · ")
                      : "No headings"}
                  </span>
                </button>
              );
            }}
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
