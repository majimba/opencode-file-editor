// The "Open file" launcher tab: path entry, recent files, and shortcuts into
// the workspace docs, brand preview and review notes.
import { For, Show } from "solid-js";
import type { Ui } from "@opencode/plugin/gui";
import { KeyCapture } from "./enter-catcher";
import { basenameOf, folderOf } from "./links";
import { forgetRecent, recent } from "./state";
import { BRAND, DOCS, REVIEW } from "./tabs";

export function Launcher(props: {
  ui: Ui;
  pathInput: string;
  setPathInput: (value: string) => void;
  busy: boolean;
  submitPath: () => void;
  open: (path: string) => void;
  browseFolder: (path: string) => void;
  openSpecial: (id: string) => void;
  base: () => string;
}) {
  return (
    <div
      style={{
        display: "flex",
        "flex-direction": "column",
        gap: "10px",
        padding: "10px",
      }}
    >
      <div style={{ display: "flex", gap: "6px", "align-items": "center" }}>
        <div style={{ flex: "1", "min-width": "0" }}>
          <KeyCapture onEnter={() => props.submitPath()}>
            <props.ui.TextInput
              value={props.pathInput}
              onInput={(value) => props.setPathInput(value)}
              label="File path"
              placeholder="Path, ~/…, or relative to this session"
              class="w-full"
            />
          </KeyCapture>
        </div>
        <props.ui.IconButton
          icon="open-file"
          label="Open file"
          onClick={() => props.submitPath()}
          disabled={props.busy}
        />
      </div>

      <div
        style={{
          display: "flex",
          gap: "4px",
          "align-items": "center",
          "flex-wrap": "wrap",
        }}
      >
        <props.ui.Button
          size="small"
          variant="ghost-muted"
          icon="folder"
          onClick={() => props.browseFolder(props.base())}
        >
          Browse files
        </props.ui.Button>
        <props.ui.Button
          size="small"
          variant="ghost-muted"
          icon="file-document"
          onClick={() => props.openSpecial(DOCS)}
        >
          Docs
        </props.ui.Button>
        <props.ui.Button
          size="small"
          variant="ghost-muted"
          icon="review"
          onClick={() => props.openSpecial(REVIEW)}
        >
          Review notes
        </props.ui.Button>
        <props.ui.Button
          size="small"
          variant="ghost-muted"
          icon="appearance"
          onClick={() => props.openSpecial(BRAND)}
        >
          Brand preview
        </props.ui.Button>
      </div>

      <Show
        when={recent().length > 0}
        fallback={
          <div
            style={{
              flex: "1",
              display: "flex",
              "flex-direction": "column",
              "align-items": "center",
              "justify-content": "center",
              gap: "10px",
              "text-align": "center",
              opacity: "0.7",
            }}
          >
            <props.ui.Icon name="open-file" size="large" />
            <div style={{ "font-size": "13px" }}>Open a file to start editing</div>
            <div
              style={{
                "font-size": "12px",
                "max-width": "34ch",
                "line-height": "1.6",
              }}
            >
              Click a file path in chat, or paste one above. Each file opens its
              own tab. Workspace docs, brand tokens and review notes live in
              their own tabs too.
            </div>
          </div>
        }
      >
        <div
          style={{
            flex: "1",
            "min-height": "0",
            display: "flex",
            "flex-direction": "column",
            gap: "2px",
            "overflow-y": "auto",
          }}
        >
          <div
            style={{
              display: "flex",
              "align-items": "center",
              "font-size": "11px",
              "text-transform": "uppercase",
              "letter-spacing": "0.06em",
              opacity: "0.5",
              padding: "2px 4px",
            }}
          >
            <span style={{ flex: "1" }}>Recent</span>
            <props.ui.Button
              size="small"
              variant="ghost-muted"
              onClick={forgetRecent}
            >
              Clear
            </props.ui.Button>
          </div>
          <For each={recent()}>
            {(path) => (
              <props.ui.Button
                variant="ghost"
                size="small"
                class="w-full"
                onClick={() => props.open(path)}
              >
                <span
                  style={{
                    display: "flex",
                    gap: "10px",
                    width: "100%",
                    "min-width": "0",
                    "text-align": "left",
                    "align-items": "baseline",
                  }}
                >
                  <span
                    style={{
                      overflow: "hidden",
                      "text-overflow": "ellipsis",
                      "white-space": "nowrap",
                    }}
                  >
                    {basenameOf(path)}
                  </span>
                  <span
                    style={{
                      flex: "1",
                      "min-width": "0",
                      opacity: "0.45",
                      "font-size": "11px",
                      "text-align": "right",
                      overflow: "hidden",
                      "text-overflow": "ellipsis",
                      "white-space": "nowrap",
                    }}
                  >
                    {folderOf(path)}
                  </span>
                </span>
              </props.ui.Button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
