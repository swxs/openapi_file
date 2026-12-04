import test from "node:test";
import assert from "node:assert/strict";
import { decideDismiss } from "../src/utils/uploadDismiss.js";

test("全部成功并到时，整块浮层退出", () => {
  assert.equal(
    decideDismiss([
      { status: "done", dismissDue: true },
      { status: "done", dismissDue: true },
    ]),
    "panel",
  );
  assert.equal(decideDismiss([{ status: "done", dismissDue: true }]), "panel");
});

test("还有未完成记录时，只让到时的那一条退出", () => {
  assert.equal(
    decideDismiss([
      { status: "done", dismissDue: true },
      { status: "uploading", dismissDue: false },
    ]),
    "row",
  );
  assert.equal(
    decideDismiss([
      { status: "done", dismissDue: true },
      { status: "error", dismissDue: false },
    ]),
    "row",
  );
  assert.equal(
    decideDismiss([
      { status: "done", dismissDue: true },
      { status: "cancelled", dismissDue: false },
    ]),
    "row",
  );
});

test("都已成功但还有记录未到时，先留在浮层里", () => {
  assert.equal(
    decideDismiss([
      { status: "done", dismissDue: true },
      { status: "done", dismissDue: false },
    ]),
    "wait",
  );
  assert.equal(decideDismiss([]), "wait");
});
