import assert from "node:assert/strict";
import test from "node:test";
import { submitOnEnter, isSubmitEnter } from "./.build/enter-submit.mjs";
import { workspaceRoot } from "./.build/host-files.mjs";

test("workspaceRoot prefers file.root, then file.absolute, then the session fallback", () => {
  assert.equal(
    workspaceRoot({ root: "/repo", absolute: "/other" }, "/fallback"),
    "/repo",
  );
  // Desktop 2.4.1 shape: the root moved to `file.absolute`.
  assert.equal(workspaceRoot({ absolute: "/repo-from-absolute" }, "/fallback"), "/repo-from-absolute");
  assert.equal(workspaceRoot({}, "/fallback"), "/fallback");
  assert.equal(workspaceRoot({ root: "", absolute: "" }, "/fallback"), "/fallback");
});

test("workspaceRoot ignores non-string host fields", () => {
  assert.equal(
    workspaceRoot({ root: undefined, absolute: () => true }, "/repo"),
    "/repo",
  );
  assert.equal(workspaceRoot({ root: 42, absolute: null }, ""), "");
});

test("Enter submits, except while composing or with Shift", () => {
  assert.equal(isSubmitEnter({ key: "Enter" }), true);
  assert.equal(isSubmitEnter({ key: "Enter", shiftKey: true }), false);
  assert.equal(isSubmitEnter({ key: "Enter", isComposing: true }), false);
  assert.equal(isSubmitEnter({ key: "Enter", keyCode: 229 }), false);
  assert.equal(isSubmitEnter({ key: "a" }), false);
});

test("submitOnEnter calls once and prevents the default only on submit", () => {
  let calls = 0;
  let prevented = 0;
  const run = () => {
    calls += 1;
  };
  const handler = submitOnEnter(run);
  const event = (key, extra = {}) => ({
    key,
    preventDefault: () => {
      prevented += 1;
    },
    ...extra,
  });
  handler(event("a"));
  assert.equal(calls, 0);
  assert.equal(prevented, 0);
  handler(event("Enter"));
  assert.equal(calls, 1);
  assert.equal(prevented, 1);
  handler(event("Enter", { isComposing: true }));
  handler(event("Enter", { shiftKey: true }));
  assert.equal(calls, 1);
});
