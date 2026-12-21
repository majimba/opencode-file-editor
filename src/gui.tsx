// Plugin wiring: panel registration, commands, chat link routing, and the main
// process's Ipc providers. The heavy lifting lives in browser.tsx, editor.tsx,
// workspace.tsx and the docs/brand/review panes.
import { readdir, stat } from "node:fs/promises";
import { spawn } from "node:child_process";
import { ErrorBoundary, Show, createEffect, createMemo } from "solid-js";
import {
  Command,
  LinkHandler,
  MenuItem,
  Panel,
  Plugin,
  usePanel,
  type PanelTab,
  type SessionRef,
} from "@opencode/plugin/gui";
import { Browser } from "./browser";
import { BrandPane } from "./brand-pane";
import { Fs, type FsClient } from "./contract";
import { DocsPane } from "./docs-pane";
import { Editor } from "./editor";
import {
  ensureDirectory,
  findWorkspaceFile,
  isTextFile,
  readTextFile,
  resolvePath,
  samePath,
  scanDocs,
  writeTextFile,
} from "./fs-core";
import { workspaceRoot } from "./host-files";
import { basenameOf, hrefPath, isFileLink, isMarkdown, isTextPath, linkBase } from "./links";
import { parseWikiHref } from "./markdown";
import { canonicalPath, relativeTo } from "./paths";
import { limitEntries, sortEntries } from "./browse";
import { ReviewPane } from "./review-pane";
import { loadReviewsFor } from "./review-state";
import { revealCommand } from "./reveal";
import {
  autoSave,
  browsePath,
  buffers,
  lineNumbers,
  rememberRecent,
  setAutoSave,
  setBrowsePath,
  setLineNumbers,
  setWordWrap,
  tick,
  wordWrap,
} from "./state";
import {
  BRAND,
  BROWSER,
  DOCS,
  LAUNCHER,
  REVIEW,
  keyFor,
  pathFromId,
  pickShown,
  tabId,
  tabKey,
} from "./tabs";
import { GUI_VERSION } from "./version";
import { Workspace } from "./workspace";

export default Plugin.define({
  i18n: {
    en: {
      title: "File editor",
      command: "Open file editor",
      menu: "File editor",
      docsCommand: "Open docs navigator",
      brandCommand: "Open brand preview",
      reviewCommand: "Open review notes",
    },
  },
  setup(ctx) {
    console.log(`[file-editor] ${GUI_VERSION}`);
    const fs = ctx.main(Fs);
    const show = (session: SessionRef, id: string) => {
      ctx.layout.open(keyFor(id), session, { tab: "select" });
    };

    ctx.add(Panel, {
      id: "editor",
      region: "side",
      // `wide` is the supported ask for the wider session minimum; `width` was
      // never part of Panel and was silently ignored.
      wide: true,
      // Relative and absolute ids are the same file; rewrite them to one form.
      normalize: ({ id, session }) => {
        if (!id.startsWith("file:")) return id;
        return tabId(canonicalPath(id.slice("file:".length), session.directory));
      },
      list: (input) => {
        // Subscribed so a dirty dot appears without reopening the panel.
        tick();

        const tabs: PanelTab[] = [
          {
            id: LAUNCHER,
            title: "Open file",
            closable: false,
            transient: true,
            pinned: true,
          },
        ];

        try {
          for (const id of input.open) {
            if (!id.startsWith("file:")) continue;
            const path = pathFromId(id, input.session.directory);
            const dirty = buffers.get(path)?.dirty ?? false;
            tabs.push({
              id,
              title: dirty ? `${basenameOf(path)} ●` : basenameOf(path),
              file: relativeTo(input.session.directory, path),
              closable: "compact",
            });
          }

          if (input.open.includes(BROWSER)) {
            tabs.push({
              id: BROWSER,
              title: basenameOf(browsePath()) || "Browse",
              closable: "compact",
            });
          }
          if (input.open.includes(DOCS)) {
            tabs.push({ id: DOCS, title: "Docs", closable: "compact" });
          }
          if (input.open.includes(REVIEW)) {
            tabs.push({ id: REVIEW, title: "Review", closable: "compact" });
          }
          if (input.open.includes(BRAND)) {
            tabs.push({ id: BRAND, title: "Brand", closable: "compact" });
          }
        } catch (error) {
          // One unreadable id from stored state must not take the strip with it;
          // the panel would stop rendering and the app would look hung.
          console.error("[file-editor] could not list tabs", error);
          return [tabs[0]!];
        }

        return tabs;
      },
      render: (props) => {
        const panel = usePanel();
        // A memo, not a plain const: `render` runs once, so reading the props
        // here directly would freeze the first tab's path into the component.
        const active = createMemo(() =>
          props.tab.id.startsWith("file:")
            ? pathFromId(props.tab.id, props.session.directory)
            : "",
        );
        // Desktop 2.4.1 moved the workspace root; keep both host shapes working.
        const root = () =>
          workspaceRoot(props.screen.file, props.session.directory);
        // Every path the panel already holds a tab or a draft for.
        const knownPaths = () => {
          const paths = new Set<string>(buffers.keys());
          const prefix = `file-editor:file:`;
          for (const id of ctx.layout.stored(props.session))
            if (id.startsWith(prefix)) paths.add(id.slice(prefix.length));
          return [...paths];
        };

        const openFile = (target: string) => {
          // The rail names workspace-relative paths; a tab is keyed by the
          // absolute file so the same file is one tab from every entry point.
          const absolute = canonicalPath(target, root());
          void (async () => {
            // One file can arrive under two spellings on a case-insensitive
            // volume. Reuse the key already open, or the second spelling starts a
            // second buffer and the next save drops the first one's edits.
            let key = absolute;
            for (const known of knownPaths()) {
              if (known === absolute) continue;
              if (await fs.sameFile({ a: known, b: absolute })) {
                key = known;
                break;
              }
            }
            rememberRecent(key);
            ctx.layout.open(tabKey(key), props.session, { tab: "select" });
          })();
        };

        const openSpecial = (id: string) => show(props.session, id);
        const workRoot = () => root();
        // Keep the reactive review list in step with the session workspace.
        createEffect(() => loadReviewsFor(workRoot()));

        // A render error must stay inside the panel. Without a boundary it
        // reaches the host and takes the window with it.
        return (
          <ErrorBoundary
            fallback={(error, reset) => (
              <div
                role="alert"
                style={{
                  display: "flex",
                  "flex-direction": "column",
                  gap: "8px",
                  padding: "14px",
                  "font-size": "12px",
                  "overflow-wrap": "anywhere",
                }}
              >
                <span style={{ "font-weight": "600" }}>
                  The file editor hit an error.
                </span>
                <span style={{ opacity: "0.7", "white-space": "pre-wrap" }}>
                  {String(error)}
                </span>
                <ctx.ui.Button size="small" onClick={() => reset()}>
                  Try again
                </ctx.ui.Button>
              </div>
            )}
          >
              <Workspace
                ui={ctx.ui}
                panel={panel}
                file={props.screen.file}
                root={workRoot()}
                active={active()}
                open={openFile}
              >
                <Show
                  when={props.tab.id === BROWSER}
                  fallback={
                    <Show
                      when={props.tab.id === DOCS}
                      fallback={
                        <Show
                          when={props.tab.id === BRAND}
                          fallback={
                            <Show
                              when={props.tab.id === REVIEW}
                              fallback={
                                <Editor
                                  fs={fs}
                                  base={() => props.session.directory}
                                  path={pathFromId(
                                    props.tab.id,
                                    props.session.directory,
                                  )}
                                  open={openFile}
                                  discard={() =>
                                    ctx.layout.close(props.tab.id, props.session)
                                  }
                                  browseFolder={(target) => {
                                    setBrowsePath(target);
                                    show(props.session, BROWSER);
                                  }}
                                  openSettings={() =>
                                    ctx.dialogs.open((dialog) => (
                                      <ctx.ui.Dialog
                                        title="Editor settings"
                                        description="Applies to every open file."
                                        footer={
                                          <ctx.ui.Button onClick={() => dialog.close()}>
                                            Done
                                          </ctx.ui.Button>
                                        }
                                      >
                                        <div
                                          style={{
                                            display: "flex",
                                            "flex-direction": "column",
                                            gap: "14px",
                                          }}
                                        >
                                          <ctx.ui.Switch
                                            label="Line numbers"
                                            checked={lineNumbers()}
                                            onChange={setLineNumbers}
                                          />
                                          <ctx.ui.Switch
                                            label="Word wrap"
                                            checked={wordWrap()}
                                            onChange={setWordWrap}
                                          />
                                          <ctx.ui.Switch
                                            label="Auto save"
                                            description="Saves after a pause. Ctrl+S always saves."
                                            checked={autoSave()}
                                            onChange={setAutoSave}
                                          />
                                        </div>
                                      </ctx.ui.Dialog>
                                    ))
                                  }
                                  openSpecial={openSpecial}
                                  ui={ctx.ui}
                                  system={ctx.system}
                                  dialogs={ctx.dialogs}
                                />
                              }
                            >
                              <ReviewPane
                                ui={ctx.ui}
                                fs={fs}
                                dialogs={ctx.dialogs}
                                system={ctx.system}
                                root={workRoot()}
                                active={active()}
                                open={openFile}
                              />
                            </Show>
                          }
                        >
                          <BrandPane
                            ui={ctx.ui}
                            fs={fs}
                            system={ctx.system}
                            root={workRoot()}
                          />
                        </Show>
                      }
                    >
                      <DocsPane
                        ui={ctx.ui}
                        fs={fs}
                        dialogs={ctx.dialogs}
                        system={ctx.system}
                        root={workRoot()}
                        active={active()}
                        open={openFile}
                      />
                    </Show>
                  }
                >
                  <Browser
                    fs={fs}
                    ui={ctx.ui}
                    dialogs={ctx.dialogs}
                    start={() => browsePath() || props.session.directory}
                    open={openFile}
                  />
                </Show>
              </Workspace>
            </ErrorBoundary>
        );
      },
    });

    const stateOf = (session: SessionRef, id: string) =>
      ctx.layout.state(keyFor(id), session);

    const editorVisible = (session: SessionRef) =>
      ctx.layout.stored(session).some((id) => stateOf(session, id) === "visible");

    const showEditor = (session: SessionRef) => {
      const stored = ctx.layout.stored(session);
      if (stored.length === 0) {
        // Nothing stored yet: the launcher tab is transient, so it is never
        // stored itself and must be opened explicitly.
        ctx.layout.open(keyFor(LAUNCHER), session, { tab: "select" });
        return;
      }
      const shown = pickShown(stored, (id) => stateOf(session, id));
      if (!shown) return;
      ctx.layout.open(keyFor(shown), session, { tab: "select" });
    };

    ctx.add(MenuItem, (): MenuItem => {
      const session = ctx.sessions.current();

      return {
        menu: "session.panel",
        id: "editor",
        title: ctx.t("menu"),
        icon: "file-tree",
        opened:
          !!session &&
          ctx.layout
            .stored(session)
            .some((id) => ctx.layout.state(keyFor(id), session) !== "closed"),
        run: () => {
          const current = ctx.sessions.current();
          // The menu asks for the panel; closing it here is what the click
          // appeared to do. Leave it on screen once it is there.
          if (!current || editorVisible(current)) return;
          showEditor(current);
        },
      };
    });

    ctx.add(Command, (): Command => ({
      id: "open",
      title: ctx.t("command"),
      bind: "mod+shift+e",
      slash: { name: "editor" },
      run: () => {
        const session = ctx.sessions.current();
        if (!session) return;
        // A keybind is a toggle, so it may close the panel. It must not close a
        // region that is showing another panel, which is what it did before.
        if (editorVisible(session)) {
          ctx.layout.side.toggle(session);
          return;
        }
        showEditor(session);
      },
    }));

    ctx.add(Command, (): Command => ({
      id: "docs",
      title: ctx.t("docsCommand"),
      slash: { name: "docs" },
      run: () => {
        const session = ctx.sessions.current();
        if (session) show(session, DOCS);
      },
    }));

    ctx.add(Command, (): Command => ({
      id: "brand",
      title: ctx.t("brandCommand"),
      slash: { name: "brand" },
      run: () => {
        const session = ctx.sessions.current();
        if (session) show(session, BRAND);
      },
    }));

    ctx.add(Command, (): Command => ({
      id: "review",
      title: ctx.t("reviewCommand"),
      slash: { name: "review" },
      run: () => {
        const session = ctx.sessions.current();
        if (session) show(session, REVIEW);
      },
    }));

    // Clicking a file path in chat, or a [[wiki link]] in a preview, opens it
    // in its own tab. Wiki links are always offered: the tab offers to create a
    // missing page, which is how a docs wiki grows.
    ctx.add(LinkHandler, {
      priority: 1000,
      match: (link) =>
        parseWikiHref(link.href) !== null ||
        (isFileLink(link) && isTextPath(hrefPath(link.href))),
      exists: async (link) => {
        if (parseWikiHref(link.href)) return true;
        const path = hrefPath(link.href);
        try {
          if (
            await fs.exists({
              path,
              base: linkBase(link, ctx.sessions.current()?.directory ?? ""),
            })
          )
            return true;
        } catch {
          // An older main process may not provide `exists`; still offer the link.
          return true;
        }
        // A missing Markdown target stays clickable so the editor can offer to
        // create it (the docs-wiki growth path for [[new-page]]).
        return isMarkdown(path);
      },
      open: (link) => {
        const session = ctx.sessions.current();
        if (!session) return;
        const wiki = parseWikiHref(link.href);
        const target = wiki ? wiki.path : hrefPath(link.href);
        const base = wiki ? session.directory : linkBase(link, session.directory);
        const path = canonicalPath(target, base);
        ctx.layout.open(tabKey(path), session, { tab: "select" });
      },
    });
  },
  main(ctx) {
    ctx.log.write("info", "file-editor main process ready");

    // A failed read or write is the only evidence a bug report can carry: the
    // window may only have room for "Load failed". Keep the detail in the app log
    // as well, and never let logging be the thing that breaks a request.
    const io = async <T,>(method: string, run: () => Promise<T>): Promise<T> => {
      try {
        return await run();
      } catch (error) {
        try {
          ctx.log.write("error", `[file-editor] ${method} failed: ${String(error)}`);
        } catch {
          // Nothing to add.
        }
        throw error;
      }
    };

    const client: FsClient = {
      read: async ({ path, base }) =>
        io("read", () => readTextFile(resolvePath(path, base))),
      write: async ({ path, base, text, expected }) =>
        io("write", () => writeTextFile(resolvePath(path, base), text, expected)),
      forceWrite: async ({ path, base, text }) =>
        io("forceWrite", () => writeTextFile(resolvePath(path, base), text, null)),
      resolve: async ({ path, base }) => resolvePath(path, base),
      reveal: async ({ path, base }) => {
        const target = resolvePath(path, base);
        try {
          const [command, args] = revealCommand(process.platform, target);
          const child = spawn(command, args, { detached: true, stdio: "ignore" });
          child.unref();
          return true;
        } catch {
          return false;
        }
      },
      list: async ({ path, base }) => {
        const folder = resolvePath(path, base);
        const entries = await io("list", () => readdir(folder, { withFileTypes: true }));
        return limitEntries(
          sortEntries(
            entries.map((entry) => ({
              name: entry.name,
              dir: entry.isDirectory(),
            })),
          ),
        );
      },
      exists: async ({ path, base }) => {
        try {
          await stat(resolvePath(path, base));
          return true;
        } catch {
          return false;
        }
      },
      isText: async ({ path, base }) =>
        io("isText", () => isTextFile(resolvePath(path, base))),
      sameFile: async ({ a, b }) => io("sameFile", () => samePath(a, b)),
      scanDocs: async ({ root }) => io("scanDocs", () => scanDocs(root)),
      findFile: async ({ root, candidates }) =>
        io("findFile", () => findWorkspaceFile(root, candidates)),
      ensureDir: async ({ path, base }) =>
        io("ensureDir", () => ensureDirectory(resolvePath(path, base))),
    };
    ctx.provide(Fs, client);
  },
});
