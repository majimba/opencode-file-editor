// Enter-to-submit for host TextInputs.
//
// OpenCode Desktop 2.5.1 (macOS) does not run Ui.TextInput's `onSubmit` when
// Enter is pressed, which made the open-file path field and dialog fields look
// broken. A wrapper element receives the bubbling keydown, so one helper handles
// Enter for every field without replacing the host's input widget.
export function isSubmitEnter(event: {
  key: string;
  shiftKey?: boolean;
  isComposing?: boolean;
  keyCode?: number;
}): boolean {
  // keyCode 229 is the legacy IME signal still sent by some WebKit builds.
  return (
    event.key === "Enter" &&
    event.shiftKey !== true &&
    event.isComposing !== true &&
    event.keyCode !== 229
  );
}

export function submitOnEnter(run: () => void) {
  return (event: {
    key: string;
    shiftKey?: boolean;
    isComposing?: boolean;
    keyCode?: number;
    preventDefault: () => void;
  }) => {
    if (!isSubmitEnter(event)) return;
    event.preventDefault();
    run();
  };
}
