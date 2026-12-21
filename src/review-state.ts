// Reactive review notes for the window. Pure validation/formatting lives in
// review.ts; persistence and localStorage live in review-store.ts; this module
// only holds the current workspace's list so every view sees updates at once.
import { createSignal } from "solid-js";
import {
  addReviewComment,
  createReviewComment,
  removeReviewComment,
  setReviewResolved,
  type ReviewComment,
} from "./review";
import { readReviews, writeReviews } from "./review-store";

const [reviewRoot, setReviewRoot] = createSignal("");
const [reviewComments, setReviewComments] = createSignal<ReviewComment[]>([]);

export { reviewComments };

/** Load a workspace's notes once, or reload when the workspace changes. */
export function loadReviewsFor(root: string) {
  const next = root || "";
  if (reviewRoot() === next) return;
  setReviewRoot(next);
  setReviewComments(readReviews(next));
}

export function addReview(
  root: string,
  input: {
    path: string;
    line: number;
    endLine?: number;
    quote?: string;
    note: string;
  },
): ReviewComment {
  loadReviewsFor(root);
  const comment = createReviewComment(input);
  const next = addReviewComment(reviewComments(), comment);
  setReviewComments(next);
  writeReviews(root, next);
  return comment;
}

export function resolveReview(root: string, id: string, resolved: boolean) {
  const next = setReviewResolved(reviewComments(), id, resolved);
  setReviewComments(next);
  writeReviews(root, next);
}

export function deleteReview(root: string, id: string) {
  const next = removeReviewComment(reviewComments(), id);
  setReviewComments(next);
  writeReviews(root, next);
}
