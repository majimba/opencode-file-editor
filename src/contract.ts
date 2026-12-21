// The window cannot touch the filesystem, so every read and write crosses IPC.
// `write` takes the content the panel believes is on disk and refuses when it
// no longer matches: the agent edits these same files while the panel is open.
//
// The contract lives in its own module so gui.tsx stays a wiring file and the
// versioned id/method fixture is still easy to read in one place.
import { Schema } from "effect";
import { Ipc } from "@opencode/plugin/gui";
import type { Entry } from "./browse";
import type { ScannedDoc, ReadResult, WriteResult } from "./fs-core";
import { formatReport } from "./report";
import { GUI_VERSION } from "./version";

const HeadingSchema = Schema.Struct({
  level: Schema.Number,
  text: Schema.String,
  line: Schema.Number,
  slug: Schema.String,
});

export const Fs = Ipc.define({
  // Bumped when methods are added: the host keeps the contract registered under
  // an id across plugin reloads, so an old id would answer with the old methods.
  id: "file-editor.fs.v5",
  methods: {
    read: {
      input: Schema.Struct({ path: Schema.String, base: Schema.String }),
      output: Schema.Struct({
        text: Schema.String,
        eol: Schema.String,
        bom: Schema.Boolean,
        mtimeMs: Schema.Number,
        size: Schema.Number,
      }),
    },
    write: {
      input: Schema.Struct({
        path: Schema.String,
        base: Schema.String,
        text: Schema.String,
        expected: Schema.String,
      }),
      output: Schema.Struct({
        message: Schema.String,
        mtimeMs: Schema.Number,
        size: Schema.Number,
      }),
    },
    forceWrite: {
      input: Schema.Struct({
        path: Schema.String,
        base: Schema.String,
        text: Schema.String,
      }),
      output: Schema.Struct({
        message: Schema.String,
        mtimeMs: Schema.Number,
        size: Schema.Number,
      }),
    },
    resolve: {
      input: Schema.Struct({ path: Schema.String, base: Schema.String }),
      output: Schema.String,
    },
    reveal: {
      input: Schema.Struct({ path: Schema.String, base: Schema.String }),
      output: Schema.Boolean,
    },
    list: {
      input: Schema.Struct({ path: Schema.String, base: Schema.String }),
      output: Schema.Struct({
        entries: Schema.Array(
          Schema.Struct({ name: Schema.String, dir: Schema.Boolean }),
        ),
        total: Schema.Number,
      }),
    },
    exists: {
      input: Schema.Struct({ path: Schema.String, base: Schema.String }),
      output: Schema.Boolean,
    },
    isText: {
      input: Schema.Struct({ path: Schema.String, base: Schema.String }),
      output: Schema.Boolean,
    },
    sameFile: {
      input: Schema.Struct({ a: Schema.String, b: Schema.String }),
      output: Schema.Boolean,
    },
    // Docs navigator: one bounded walk of the workspace, returning headings so
    // the panel can build an index without reading every doc in the window.
    scanDocs: {
      input: Schema.Struct({ root: Schema.String }),
      output: Schema.Array(
        Schema.Struct({
          path: Schema.String,
          title: Schema.String,
          headings: Schema.Array(HeadingSchema),
        }),
      ),
    },
    // Brand kit discovery: candidate paths are relative to the workspace root;
    // the first existing file (or "" when none exists) comes back resolved.
    findFile: {
      input: Schema.Struct({
        root: Schema.String,
        candidates: Schema.Array(Schema.String),
      }),
      output: Schema.String,
    },
    // Generated files (docs index, review report) live under .opencode, which
    // may not exist yet in a workspace.
    ensureDir: {
      input: Schema.Struct({ path: Schema.String, base: Schema.String }),
      output: Schema.Boolean,
    },
  },
});

export type FsClient = {
  read(input: { path: string; base: string }): Promise<ReadResult>;
  write(input: {
    path: string;
    base: string;
    text: string;
    expected: string;
  }): Promise<WriteResult>;
  forceWrite(input: {
    path: string;
    base: string;
    text: string;
  }): Promise<WriteResult>;
  resolve(input: { path: string; base: string }): Promise<string>;
  reveal(input: { path: string; base: string }): Promise<boolean>;
  list(input: {
    path: string;
    base: string;
  }): Promise<{ entries: readonly Entry[]; total: number }>;
  exists(input: { path: string; base: string }): Promise<boolean>;
  isText(input: { path: string; base: string }): Promise<boolean>;
  sameFile(input: { a: string; b: string }): Promise<boolean>;
  scanDocs(input: { root: string }): Promise<readonly ScannedDoc[]>;
  findFile(input: { root: string; candidates: readonly string[] }): Promise<string>;
  ensureDir(input: { path: string; base: string }): Promise<boolean>;
};

/**
 * The facts a bug report needs and a screenshot cannot carry. GUI_VERSION and
 * the contract id say whether the report is about a build that already has the
 * fix; the status line is where the actual error message ends up.
 */
export function buildReport(
  facts: Record<string, string | number | boolean>,
): string {
  return formatReport({
    version: GUI_VERSION,
    contract: Fs.id,
    platform: navigator.platform || "",
    userAgent: navigator.userAgent,
    facts,
  });
}
