import { test } from "node:test";
import assert from "node:assert/strict";
import { codeAndName, parseTrashTab, restoreBlockReason, TRASH_MSG, trashAuditEntry, trashTabHref } from "./trash-model";

// OGS-374 — xoá mềm / khôi phục Task, Project + trang Đã xoá.

test("tab trang Đã xoá: Task mặc định, ?tab=project", () => {
  assert.equal(parseTrashTab(undefined), "task");
  assert.equal(parseTrashTab("project"), "project");
  assert.equal(parseTrashTab("lạ"), "task");
  assert.equal(trashTabHref("task"), "/deleted");
  assert.equal(trashTabHref("project"), "/deleted?tab=project");
});

test("khôi phục subtask / việc con khi việc cha (không phải Epic) còn đã xoá → chặn 'Khôi phục việc cha trước'", () => {
  assert.equal(restoreBlockReason({ deleted: true, parent: { deleted: true, isEpic: false } }), TRASH_MSG.restoreParentFirst);
  assert.equal(restoreBlockReason({ deleted: true, parent: { deleted: false, isEpic: false } }), null);
  // Story dưới Epic đã xoá: Story vốn vẫn hiện khi Epic bị xoá → khôi phục được.
  assert.equal(restoreBlockReason({ deleted: true, parent: { deleted: true, isEpic: true } }), null);
  assert.equal(restoreBlockReason({ deleted: true, parent: null }), null);
  assert.equal(restoreBlockReason({ deleted: false, parent: null }), TRASH_MSG.notDeleted);
});

test("audit_log: 1 dòng mỗi lần xoá / khôi phục, kèm mã, tên, người làm", () => {
  const del = trashAuditEntry({ action: "work_item.delete", actorId: "u1", actorName: "CEO", id: "w1", code: "TASK-0001", title: "Việc A", spaceId: "s1" });
  assert.equal(del.entityType, "work_item");
  assert.equal(del.entityId, "w1");
  assert.equal(del.actorId, "u1");
  assert.deepEqual(del.after, { code: "TASK-0001", title: "Việc A", spaceId: "s1", by: { id: "u1", name: "CEO" }, deleted: true });
  assert.equal(del.before.deleted, false);
  const restore = trashAuditEntry({ action: "project.restore", actorId: "u1", actorName: null, id: "p1", code: "PRJ001", title: "Dự án", spaceId: "s1" });
  assert.equal(restore.entityType, "space_project");
  assert.equal(restore.before.deleted, true);
  assert.equal(restore.after.deleted, false);
});

test("hộp xác nhận: 'Xoá <mã> <tên>?'; không có mã → tên trong ngoặc kép", () => {
  assert.equal(codeAndName("TASK-0042", "Gửi báo giá"), "TASK-0042 Gửi báo giá");
  assert.equal(codeAndName(null, "Gửi báo giá"), '"Gửi báo giá"');
});
