// Window-wide state shared by every tab and special view. Kept out of gui.tsx
// so each component imports only what it reads and no file owns the whole app.
import { createSignal } from "solid-js";
import { parseRecent, pushRecent, serializeRecent } from "./recent";

// One buffer per path, so switching tabs does not throw away unsaved text.
// The host owns which tabs exist and their order; this only caches their state.
export type Buffer = { text: string; baseline: string; dirty: boolean };
export const buffers = new Map<string, Buffer>();

const [tick, setTick] = createSignal(0);
export { tick };

export function bump() {
  setTick((value) => value + 1);
}

// Panel-wide preferences: every tab and the settings dialog read the same ones.
export const [lineNumbers, setLineNumbers] = createSignal(true);
export const [wordWrap, setWordWrap] = createSignal(false);
export const [autoSave, setAutoSave] = createSignal(true);

// The launcher's recent list. Stored in the window so it survives restarts.
const RECENT_KEY = "file-editor:recent";

function readRecent() {
  try {
    return parseRecent(localStorage.getItem(RECENT_KEY));
  } catch {
    return [];
  }
}

export const [recent, setRecent] = createSignal<string[]>(readRecent());

export function rememberRecent(path: string) {
  const next = pushRecent(recent(), path);
  setRecent(next);
  try {
    localStorage.setItem(RECENT_KEY, serializeRecent(next));
  } catch {
    // A blocked or full storage keeps the list for this session only.
  }
}

export function forgetRecent() {
  setRecent([]);
  try {
    localStorage.removeItem(RECENT_KEY);
  } catch {
    // Nothing to clear.
  }
}

// The folder the single Browse tab shows; navigating inside it does not add tabs.
export const [browsePath, setBrowsePath] = createSignal("");

// The rail's filter is shared by every tab, so switching files does not clear it.
// Expansion lives in the host file model and survives on its own.
export const [railQuery, setRailQuery] = createSignal("");

// Fallbacks for a host that predates the shared panel sidebar.
export const [railFallbackOpen, setRailFallbackOpen] = createSignal(true);
export const [railFallbackWidth, setRailFallbackWidth] = createSignal(240);
