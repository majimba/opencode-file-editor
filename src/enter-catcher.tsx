// Capture-phase keyboard bridge for host TextInputs.
//
// OpenCode Desktop 2.5.1 on macOS does not fire Ui.TextInput's `onSubmit`, and
// its input swallows/re-routes bubbling key events. A capture listener on an
// ancestor sees Enter (and arrow/Escape for the rail filter) before the host
// widget handles it, without replacing the app's own input styling.
import { createSignal, onCleanup, onMount, type JSX } from "solid-js";
import { isSubmitEnter } from "./enter-submit";

export function KeyCapture(props: {
  onEnter?: () => void;
  onKeyDown?: (event: KeyboardEvent) => void;
  children: JSX.Element;
}) {
  const [element, setElement] = createSignal<HTMLDivElement>();

  onMount(() => {
    const node = element();
    if (!node) return;
    const handler = (event: KeyboardEvent) => {
      if (props.onKeyDown) {
        props.onKeyDown(event);
        return;
      }
      if (props.onEnter && isSubmitEnter(event)) {
        event.preventDefault();
        props.onEnter();
      }
    };
    node.addEventListener("keydown", handler, true);
    onCleanup(() => node.removeEventListener("keydown", handler, true));
  });

  return <div ref={setElement}>{props.children}</div>;
}
