// Folder browser tab: parent/breadcrumb navigation, listing, and "new file".
import { For, Show, createSignal, onMount } from "solid-js";
import type { Dialogs, Ui } from "@opencode/plugin/gui";
import { KeyCapture } from "./enter-catcher";
import { parentOf, type Entry } from "./browse";
import type { FsClient } from "./contract";
import { canonicalPath } from "./paths";
import { setBrowsePath } from "./state";
import { explain } from "./status";
import { crumbTrail } from "./view";

export function Browser(props: {
  fs: FsClient;
  ui: Ui;
  start: () => string;
  open: (path: string) => void;
  dialogs: Dialogs;
}) {
  // The initial folder is a snapshot; every later move goes through read().
  // eslint-disable-next-line solid/reactivity -- initialization, not a tracked read
  const [cwd, setCwd] = createSignal(props.start());
  const [entries, setEntries] = createSignal<readonly Entry[]>([]);
  const [total, setTotal] = createSignal(0);
  const [status, setStatus] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  let seq = 0;

  /** Create an empty file in the folder being browsed and open it. */
  function newFile() {
    props.dialogs.open((dialog) => {
      const [name, setName] = createSignal("");
      const [message, setMessage] = createSignal("");
      const create = async () => {
        const value = name().trim();
        if (!value) {
          setMessage("Enter a file name.");
          return;
        }
        try {
          const absolute = await props.fs.resolve({
            path: value,
            base: cwd(),
          });
          // Creating over an existing file would truncate it.
          if (await props.fs.exists({ path: absolute, base: cwd() })) {
            setMessage("That file already exists. Choose another name.");
            return;
          }
          await props.fs.forceWrite({ path: absolute, base: cwd(), text: "" });
          dialog.close();
          props.open(absolute);
          // The listing is a snapshot; show the new file in it too.
          void read(cwd());
        } catch (error) {
          setMessage(`Could not create it: ${explain(error)}`);
        }
      };

      return (
        <props.ui.Dialog
          title="New file"
          description={`Created in ${cwd() || "the workspace"}.`}
          footer={
            <>
              <props.ui.Button onClick={() => dialog.close()}>
                Cancel
              </props.ui.Button>
              <props.ui.Button
                variant="contrast"
                onClick={() => void create()}
              >
                Create
              </props.ui.Button>
            </>
          }
        >
          <KeyCapture onEnter={() => void create()}>
            <props.ui.TextInput
              label="File name"
              value={name()}
              onInput={setName}
              placeholder="notes.md"
              autofocus
            />
          </KeyCapture>
          <Show when={message()}>
            <div style={{ "font-size": "11.5px", opacity: "0.7" }}>
              {message()}
            </div>
          </Show>
        </props.ui.Dialog>
      );
    });
  }

  async function read(dir: string) {
    const run = ++seq;
    setBusy(true);
    try {
      const result = await props.fs.list({ path: dir, base: "" });
      if (run !== seq) return;
      setEntries(result.entries);
      setTotal(result.total);
      setCwd(dir);
      setStatus("");
    } catch (error) {
      if (run !== seq) return;
      setEntries([]);
      setTotal(0);
      setStatus(explain(error));
    } finally {
      if (run === seq) setBusy(false);
    }
  }

  function go(dir: string) {
    if (!dir) return;
    setBrowsePath(dir);
    void read(dir);
  }

  onMount(() => void read(props.start()));

  return (
    <div
      style={{
        display: "flex",
        "flex-direction": "column",
        height: "100%",
        "box-sizing": "border-box",
      }}
    >
      <div
        style={{
          display: "flex",
          gap: "4px",
          "align-items": "center",
          padding: "4px 8px",
          "border-bottom":
            "1px solid color-mix(in srgb, currentColor 12%, transparent)",
          overflow: "hidden",
          "white-space": "nowrap",
        }}
      >
        <props.ui.IconButton
          icon="arrow-up"
          label="Parent folder"
          size="small"
          disabled={!parentOf(cwd())}
          onClick={() => go(parentOf(cwd()))}
        />
        <For each={crumbTrail(cwd())}>
          {(crumb, index) => (
            <>
              <Show when={index() > 0}>
                <span style={{ opacity: "0.3" }}>›</span>
              </Show>
              <props.ui.Button
                size="small"
                variant="ghost-muted"
                onClick={() => go(crumb.path)}
              >
                {crumb.name}
              </props.ui.Button>
            </>
          )}
        </For>
        <span style={{ flex: "1" }} />
        <props.ui.IconButton
          icon="plus"
          label="New file here"
          size="small"
          onClick={newFile}
        />
        <Show when={busy()}>
          <props.ui.Loader size="small" />
        </Show>
      </div>

      <div
        style={{
          flex: "1",
          "min-height": "0",
          "overflow-y": "auto",
          padding: "4px",
        }}
      >
        <For each={entries()}>
          {(entry) => {
            const target = () => canonicalPath(entry.name, cwd());
            return (
              <props.ui.Button
                variant="ghost"
                size="small"
                class="w-full"
                onClick={() =>
                  entry.dir ? go(target()) : props.open(target())
                }
              >
                <span
                  style={{
                    display: "flex",
                    gap: "8px",
                    width: "100%",
                    "min-width": "0",
                    "align-items": "center",
                    "text-align": "left",
                  }}
                >
                  <span
                    style={{
                      display: "flex",
                      // Folders read as amber, files stay neutral: the usual
                      // file-tree colour code, without inventing a palette.
                      color: entry.dir
                        ? "var(--color-folder, #d9a441)"
                        : undefined,
                      opacity: entry.dir ? undefined : "0.65",
                    }}
                  >
                    <props.ui.Icon
                      name={entry.dir ? "folder" : "file-document"}
                      size="small"
                    />
                  </span>
                  <span
                    style={{
                      overflow: "hidden",
                      "text-overflow": "ellipsis",
                      "white-space": "nowrap",
                      "font-weight": entry.dir ? "600" : undefined,
                    }}
                  >
                    {entry.name}
                  </span>
                </span>
              </props.ui.Button>
            );
          }}
        </For>
        <Show when={entries().length > 0 && entries().length < total()}>
          <div
            style={{
              padding: "6px 10px",
              "font-size": "11.5px",
              opacity: "0.6",
            }}
          >
            Showing the first {entries().length} of {total()} entries.
          </div>
        </Show>
        <Show when={entries().length === 0}>
          <div style={{ padding: "10px", "font-size": "12px", opacity: "0.6" }}>
            {busy()
              ? "Loading…"
              : status()
                ? `Could not read this folder: ${status()}`
                : "This folder is empty."}
          </div>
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
