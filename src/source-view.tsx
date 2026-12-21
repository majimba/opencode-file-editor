// The source editor layer: a native textarea with an optional painted syntax
// layer, a gutter that follows wrapped rows, and the keyboard contract a code
// editor is expected to own (Tab, Cmd/Ctrl+F, Cmd/Ctrl+/, Cmd/Ctrl+S, undo/redo).
//
// State that the rest of the editor needs (caret, selection, scroll-to-match) is
// exposed through a small handle, so find/replace and edits can stay in
// editor.tsx without reaching into DOM refs.
import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount, type JSX } from "solid-js";
import { commentToken, indentLines, outdentLines, toggleComment, INDENT, type EditResult } from "./edit";
import { detectLanguage, highlight, type TokenKind } from "./highlight";
import { gutterText } from "./view";

// One palette for the source view. The host may define its own syntax colours;
// these fallbacks are mid-tone so they read on a light and a dark panel alike.
const SYNTAX_COLOURS: Record<TokenKind, JSX.CSSProperties | undefined> = {
  plain: undefined,
  comment: { opacity: "0.6" },
  keyword: { color: "var(--color-syntax-keyword, #a15ce8)" },
  string: { color: "var(--color-syntax-string, #3f9142)" },
  number: { color: "var(--color-syntax-number, #b0741b)" },
  literal: { color: "var(--color-syntax-literal, #2b7fd4)" },
};

export type SourceHandle = {
  focus(): void;
  selection(): { start: number; end: number };
  setSelection(start: number, end: number): void;
  scrollToRange(match: { start: number; end: number }): void;
};

export function SourceView(props: {
  path: string;
  text: string;
  findOpen: boolean;
  lineNumbers: boolean;
  wordWrap: boolean;
  onEdit: (value: string) => void;
  onApplyEdit: (result: EditResult) => void;
  onSave: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenFind: () => void;
  onCloseFind: () => void;
  onStatus: (message: string) => void;
  onReady: (handle: SourceHandle) => void;
}) {
  // While an input method composes, the textarea must show its own text.
  const [composing, setComposing] = createSignal(false);
  const [wrappedRows, setWrappedRows] = createSignal<number[]>([]);
  const [area, setArea] = createSignal<HTMLTextAreaElement>();
  const [mirror, setMirror] = createSignal<HTMLDivElement>();
  let gutter: HTMLDivElement | undefined;
  let paint: HTMLPreElement | undefined;
  let measureTimer: ReturnType<typeof setTimeout> | undefined;

  const tokens = createMemo(() => {
    if (composing() || props.text === "") return undefined;
    return highlight(props.text, detectLanguage(props.path));
  });
  const numbers = () => {
    const lines = Math.max(1, props.text.split("\n").length);
    return gutterText(lines, props.wordWrap ? wrappedRows() : []);
  };

  // A wrapped line spans several rows. Measure each logical line in a hidden box
  // with the textarea's own styles so the gutter can leave a blank row for every
  // continuation, keeping the numbers beside the first row of their line.
  function scheduleMeasure() {
    clearTimeout(measureTimer);
    measureTimer = setTimeout(measure, 120);
  }

  function measurePaint() {
    const field = area();
    if (!field || !paint) return;
    paint.style.width = `${field.clientWidth}px`;
    paint.style.height = `${field.clientHeight}px`;
  }

  function measure() {
    const box = mirror();
    const field = area();
    // The painted layer has to match the textarea's client box exactly: the same
    // width wraps at the same place, and the scrollbar is not part of it.
    measurePaint();
    if (!props.wordWrap || !props.lineNumbers || !box || !field) {
      setWrappedRows([]);
      return;
    }

    const style = getComputedStyle(field);
    const lineHeight = parseFloat(style.lineHeight) || 20;
    const width =
      field.clientWidth -
      parseFloat(style.paddingLeft) -
      parseFloat(style.paddingRight) -
      1;
    if (width <= 0) return;

    box.style.width = `${width}px`;
    const rows = props.text.split("\n").map((line) => {
      box.textContent = line.length > 0 ? line : "\u00a0";
      const height = box.getBoundingClientRect().height;
      return Math.max(1, Math.round(height / lineHeight));
    });

    setWrappedRows(rows);
    if (gutter) gutter.scrollTop = field.scrollTop;
  }

  createEffect(() => {
    const hasText = props.text.length > 0;
    const measured = props.wordWrap && props.lineNumbers;
    const painted = tokens() !== undefined;
    // The paint box mounts with the tokens, so size it now rather than waiting
    // for the debounce: a wrong width means the two layers wrap differently.
    if (hasText || measured || painted) requestAnimationFrame(measurePaint);
    scheduleMeasure();
  });

  createEffect(() => {
    const field = area();
    if (!field) return;
    const observer = new ResizeObserver(() => scheduleMeasure());
    observer.observe(field);
    onCleanup(() => observer.disconnect());
    scheduleMeasure();
  });

  onCleanup(() => clearTimeout(measureTimer));

  const handle: SourceHandle = {
    focus() {
      area()?.focus();
    },
    selection() {
      const field = area();
      return {
        start: field?.selectionStart ?? 0,
        end: field?.selectionEnd ?? 0,
      };
    },
    setSelection(start, end) {
      const field = area();
      if (!field) return;
      field.setSelectionRange(start, end);
    },
    scrollToRange(match) {
      const field = area();
      if (!field) return;
      // A textarea cannot scroll a range into view, so the target is computed:
      // the visual row of the line, using the wrap measurements the gutter takes.
      const line = props.text.slice(0, match.start).split("\n").length - 1;
      const rows = wrappedRows();
      let visual = 0;
      for (let index = 0; index < line; index += 1)
        visual += Math.max(1, rows[index] ?? 1);
      const lineHeight = Number.parseFloat(getComputedStyle(field).lineHeight) || 20;
      field.scrollTop = Math.max(0, visual * lineHeight - field.clientHeight / 2);
    },
  };

  onMount(() => props.onReady(handle));

  return (
    <>
      <Show when={props.lineNumbers}>
        <div
          ref={(element) => (gutter = element)}
          aria-hidden="true"
          style={{
            "flex-shrink": "0",
            "overflow-y": "hidden",
            padding: "10px 6px 10px 10px",
            "text-align": "right",
            // Newlines in the numbers string must stay newlines.
            "white-space": "pre",
            "border-right":
              "1px solid color-mix(in srgb, currentColor 8%, transparent)",
            "font-family":
              "var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace)",
            "font-size": "12.5px",
            "line-height": "1.65",
            opacity: "0.35",
            "user-select": "none",
            "font-variant-numeric": "tabular-nums",
          }}
        >
          {numbers()}
        </div>
      </Show>
      <div
        style={{
          flex: "1",
          "min-width": "0",
          "min-height": "0",
          position: "relative",
          display: "flex",
        }}
      >
        <Show when={tokens()}>
          {(list) => (
            <pre
              ref={(element) => {
                paint = element;
                // Size it now: the debounce would leave one frame with the
                // wrong wrap width.
                measurePaint();
              }}
              aria-hidden="true"
              style={{
                position: "absolute",
                top: "0",
                left: "0",
                width: "100%",
                height: "100%",
                margin: "0",
                padding: "10px 12px",
                "box-sizing": "border-box",
                overflow: "hidden",
                "pointer-events": "none",
                "font-family":
                  "var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace)",
                "font-size": "12.5px",
                "line-height": "1.65",
                "tab-size": "2",
                "white-space": props.wordWrap ? "pre-wrap" : "pre",
                // Match the textarea's own wrapping: it breaks at spaces,
                // not inside a word, so the layer must not break earlier.
                "overflow-wrap": "normal",
                color: "inherit",
              }}
            >
              <For each={list()}>
                {(token) => (
                  <span style={SYNTAX_COLOURS[token.kind]}>{token.text}</span>
                )}
              </For>
              {/* Keeps the last, empty line as tall as the textarea's. */}
              <span>{"\u200b"}</span>
            </pre>
          )}
        </Show>

        <textarea
          ref={setArea}
          value={props.text}
          onInput={(event) => props.onEdit(event.currentTarget.value)}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          onScroll={(event) => {
            const field = event.currentTarget;
            if (gutter) gutter.scrollTop = field.scrollTop;
            // The painted text is not scrollable, so it follows by hand.
            if (paint) {
              paint.scrollTop = field.scrollTop;
              paint.scrollLeft = field.scrollLeft;
            }
          }}
          onPaste={(event) => {
            const pasted = event.clipboardData?.getData("text/plain");
            // An empty paste must never delete a selection (or the whole file).
            event.preventDefault();
            if (!pasted) {
              props.onStatus("Clipboard has no text to paste.");
              return;
            }

            const field = event.currentTarget;
            const start = field.selectionStart ?? props.text.length;
            const end = field.selectionEnd ?? start;
            props.onEdit(props.text.slice(0, start) + pasted + props.text.slice(end));
            requestAnimationFrame(() => {
              field.selectionStart = field.selectionEnd = start + pasted.length;
            });
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && props.findOpen) {
              event.preventDefault();
              props.onCloseFind();
              return;
            }

            // Tab must indent, not move focus out of the editor.
            if (event.key === "Tab") {
              event.preventDefault();
              const field = event.currentTarget;
              props.onApplyEdit(
                event.shiftKey
                  ? outdentLines(props.text, field.selectionStart, field.selectionEnd, INDENT)
                  : indentLines(props.text, field.selectionStart, field.selectionEnd, INDENT),
              );
              return;
            }

            const mod = event.ctrlKey || event.metaKey;
            if (!mod) return;

            const key = event.key.toLowerCase();
            if (key === "f") {
              event.preventDefault();
              props.onOpenFind();
              return;
            }
            if (key === "/") {
              // Taken whatever happens: on a Mac the keystroke otherwise types
              // a "/" into a JSON or CSS file.
              event.preventDefault();
              const token = commentToken(props.path);
              if (!token) {
                props.onStatus("This file type has no line comment.");
                return;
              }
              const field = event.currentTarget;
              props.onApplyEdit(
                toggleComment(props.text, field.selectionStart, field.selectionEnd, token),
              );
              return;
            }
            if (key === "s") {
              event.preventDefault();
              props.onSave();
              return;
            }
            if (key === "z") {
              event.preventDefault();
              if (event.shiftKey) props.onRedo();
              else props.onUndo();
              return;
            }
            if (key === "y") {
              event.preventDefault();
              props.onRedo();
            }
          }}
          spellcheck={false}
          placeholder="Changes autosave after a pause; Ctrl+S saves now."
          class={
            tokens()
              ? "file-editor-code file-editor-painted"
              : "file-editor-code"
          }
          style={{
            flex: "1",
            "min-width": "0",
            "min-height": "0",
            resize: "none",
            // Above the painted text: the caret and the selection belong to
            // the textarea, and must not be covered by coloured glyphs.
            position: "relative",
            padding: "10px 12px",
            border: "none",
            outline: "none",
            background: "transparent",
            color: "inherit",
            // The coloured text is painted underneath. Hiding only the fill
            // keeps the caret and the selection background, which a
            // transparent `color` would take with it.
            "-webkit-text-fill-color": tokens() ? "transparent" : "inherit",
            "font-family":
              "var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace)",
            "font-size": "12.5px",
            "line-height": "1.65",
            "tab-size": "2",
            "white-space": props.wordWrap ? "pre-wrap" : "pre",
            "overflow-x": props.wordWrap ? "hidden" : "auto",
          }}
        />
      </div>
      <div
        ref={setMirror}
        aria-hidden="true"
        style={{
          position: "absolute",
          top: "0",
          left: "0",
          visibility: "hidden",
          "pointer-events": "none",
          "box-sizing": "content-box",
          margin: "0",
          padding: "0",
          border: "0",
          "white-space": "pre-wrap",
          "overflow-wrap": "break-word",
          "font-family":
            "var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace)",
          "font-size": "12.5px",
          "line-height": "1.65",
          "tab-size": "2",
        }}
      />
    </>
  );
}
