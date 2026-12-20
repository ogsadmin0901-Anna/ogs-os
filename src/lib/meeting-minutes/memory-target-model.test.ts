import { test } from "node:test";
import assert from "node:assert/strict";
import { meetingSourceRef, memoryFileHref, planMeetingFolder } from "./memory-target-model";

const folders = [
  { id: "memory-root", kind: "corp", projectId: null },
  { id: "mpj-p1", kind: "project", projectId: "p1" },
];

test("sự kiện gắn việc có dự án → thư mục dự án", () => {
  assert.deepEqual(planMeetingFolder({ projectId: "p1", spaceId: "s1" }, folders), { level: "project", folderId: "mpj-p1" });
});

test("không có dự án → thư mục space ở \"Theo space\"", () => {
  assert.deepEqual(planMeetingFolder({ projectId: null, spaceId: "s1" }, folders), { level: "space", spaceId: "s1" });
});

test("dự án chưa có thư mục (đã xoá) → về thư mục space", () => {
  assert.deepEqual(planMeetingFolder({ projectId: "gone", spaceId: "s1" }, folders), { level: "space", spaceId: "s1" });
});

test("khoá file + link mở file trong Bộ nhớ", () => {
  assert.equal(meetingSourceRef("rec1"), "meeting-recording:rec1");
  assert.equal(memoryFileHref({ id: "f1", folderId: "msp-s1" }), "/users/agents/memory?folder=msp-s1&file=f1");
});
