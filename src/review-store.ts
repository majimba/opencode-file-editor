// localStorage persistence for review comments, one bucket per workspace root.
// Every storage access is guarded: disabled storage, private browsing and quota
// errors must degrade to "not persisted", never break the editor. Module import
// touches nothing; storage is read only inside the functions.

import {
  parseReviewState,
  serializeReviewState,
  type ReviewComment,
} from "./review";

const KEY_PREFIX = "file-editor:reviews:";

type StorageBox = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

function normalizeRoot(root: string): string {
  const text = (typeof root === "string" ? root : "").trim().replace(/\\/g, "/");
  const stripped = text.replace(/\/+$/, "");
  if (stripped.length > 0) return stripped;
  return text.startsWith("/") ? "/" : "";
}

export function reviewStorageKey(root: string): string {
  return `${KEY_PREFIX}${normalizeRoot(root)}`;
}

function storageBox(): StorageBox | null {
  try {
    const candidate: unknown = (
      globalThis as typeof globalThis & { localStorage?: unknown }
    ).localStorage;
    if (typeof candidate !== "object" || candidate === null) return null;
    const box = candidate as Partial<StorageBox>;
    if (typeof box.getItem !== "function" || typeof box.setItem !== "function") {
      return null;
    }
    return box as StorageBox;
  } catch {
    return null;
  }
}

export function readReviews(root: string): ReviewComment[] {
  const box = storageBox();
  if (box === null) return [];
  try {
    return parseReviewState(box.getItem(reviewStorageKey(root)));
  } catch {
    return [];
  }
}

export function writeReviews(
  root: string,
  comments: readonly ReviewComment[],
): boolean {
  const box = storageBox();
  if (box === null) return false;
  try {
    box.setItem(reviewStorageKey(root), serializeReviewState(comments));
    return true;
  } catch {
    return false;
  }
}
