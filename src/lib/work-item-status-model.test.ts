import { test } from "node:test";
import assert from "node:assert/strict";
import { hasEvidence, nextBlockedReason, patchTouchesStatusGate, STATUS_GATE_MSG, statusGateError, type StatusGateInput } from "./work-item-status-model";
import { CLOSED_STATUSES, isClosedStatus, statusLabel, WORK_ITEM_STATUSES } from "./work-item-status";
import { displayCode, formatTaskCode, legacyCode, matchesWorkItemQuery, normalizeTaskCode, userTaskCode, userTaskLabel, userTaskParts } from "./work-item-task-code";

const base: StatusGateInput = { status: "TODO", assigneeId: null, blockedReason: null, requireEvidence: false, hasEvidence: false, statusChanged: true };

test("Cần làm / Hủy không cần PIC", () => {
  assert.equal(statusGateError(base), null);
  assert.equal(statusGateError({ ...base, status: "CANCELLED" }), null);
});

test("Đang làm / Chờ duyệt / Xong bắt buộc PIC", () => {
  for (const status of ["IN_PROGRESS", "IN_REVIEW", "DONE"] as const) {
    assert.equal(statusGateError({ ...base, status }), STATUS_GATE_MSG.needAssignee);
    assert.equal(statusGateError({ ...base, status, assigneeId: "u1" }), null);
  }
});

test("Bị chặn bắt buộc lý do (khoảng trắng không tính)", () => {
  assert.equal(statusGateError({ ...base, status: "BLOCKED" }), STATUS_GATE_MSG.needBlockedReason);
  assert.equal(statusGateError({ ...base, status: "BLOCKED", blockedReason: "   " }), STATUS_GATE_MSG.needBlockedReason);
  assert.equal(statusGateError({ ...base, status: "BLOCKED", blockedReason: "Chờ khách gửi file" }), null);
});

test("Xong + loại bắt buộc minh chứng: thiếu minh chứng thì chặn, chỉ lúc chuyển sang Xong", () => {
  const done = { ...base, status: "DONE" as const, assigneeId: "u1", requireEvidence: true };
  assert.equal(statusGateError(done), STATUS_GATE_MSG.needEvidence);
  assert.equal(statusGateError({ ...done, hasEvidence: true }), null);
  assert.equal(statusGateError({ ...done, statusChanged: false }), null);
  assert.equal(statusGateError({ ...done, requireEvidence: false }), null);
});

test("Minh chứng = link kết quả hoặc file", () => {
  assert.equal(hasEvidence([], 0), false);
  assert.equal(hasEvidence(["  "], 0), false);
  assert.equal(hasEvidence(["https://a.vn"], 0), true);
  assert.equal(hasEvidence(null, 1), true);
});

test("Lý do bị chặn: rời Bị chặn thì xoá, ở Bị chặn thì giữ / ghi mới", () => {
  assert.equal(nextBlockedReason({ nextStatus: "IN_PROGRESS", patchReason: undefined, currentReason: "x" }), null);
  assert.equal(nextBlockedReason({ nextStatus: "IN_PROGRESS", patchReason: undefined, currentReason: null }), undefined);
  assert.equal(nextBlockedReason({ nextStatus: "BLOCKED", patchReason: undefined, currentReason: "x" }), undefined);
  assert.equal(nextBlockedReason({ nextStatus: "BLOCKED", patchReason: "  y  ", currentReason: "x" }), "y");
  assert.equal(nextBlockedReason({ nextStatus: "BLOCKED", patchReason: "  ", currentReason: "x" }), null);
});

test("Chỉ kiểm khi bản sửa đụng trạng thái / PIC / lý do", () => {
  assert.equal(patchTouchesStatusGate({}), false);
  assert.equal(patchTouchesStatusGate({ status: "DONE" }), true);
  assert.equal(patchTouchesStatusGate({ assigneeId: null }), true);
  assert.equal(patchTouchesStatusGate({ blockedReason: "" }), true);
});

test("Đã đóng = Xong hoặc Hủy", () => {
  assert.deepEqual([...CLOSED_STATUSES], ["DONE", "CANCELLED"]);
  assert.deepEqual(WORK_ITEM_STATUSES.filter(isClosedStatus), ["DONE", "CANCELLED"]);
  assert.equal(isClosedStatus(null), false);
  assert.deepEqual(WORK_ITEM_STATUSES.map(statusLabel), ["Cần làm", "Đang làm", "Chờ duyệt", "Xong", "Bị chặn", "Hủy"]);
});

test("Mã TASK: đệm 4 chữ số, vượt 9999 thì dài thêm", () => {
  assert.equal(formatTaskCode(1), "TASK-0001");
  assert.equal(formatTaskCode(9999), "TASK-9999");
  assert.equal(formatTaskCode(10000), "TASK-10000");
  assert.equal(normalizeTaskCode("task-7"), "TASK-0007");
  assert.equal(normalizeTaskCode("TASK 0012"), "TASK-0012");
  assert.equal(normalizeTaskCode("OGS-7"), null);
  assert.equal(normalizeTaskCode("TASK-0"), null);
});

test("Hiển thị mã (OGS-331): chỉ TASK; chưa có TASK → rỗng, không bao giờ quay về khoá KEY-n", () => {
  assert.equal(legacyCode("OGS", 35), "OGS-35");
  assert.equal(legacyCode(null, 35), null);
  assert.equal(displayCode({ taskCode: "TASK-0042" }), "TASK-0042");
  assert.equal(displayCode({ taskCode: null }), "");
});

test("Mã + tên người dùng thấy (OGS-331 AC4): TASK / TASK cha › việc con / chỉ tên", () => {
  const item = { taskCode: "TASK-0360", title: "Việc của tôi: Daily Focus" };
  assert.deepEqual(userTaskParts(item), { code: "TASK-0360", name: "Việc của tôi: Daily Focus", sub: false });
  assert.equal(userTaskLabel(userTaskParts(item)), "TASK-0360 Việc của tôi: Daily Focus");
  assert.equal(userTaskCode(userTaskParts(item)), "TASK-0360");
  const sub = userTaskParts(item, { title: " Nút Tick Done " });
  assert.equal(userTaskLabel(sub), "TASK-0360 › Nút Tick Done");
  assert.equal(userTaskCode(sub), "TASK-0360 › Nút Tick Done");
  const bare = userTaskParts({ taskCode: null, title: "Việc chưa cấp số" });
  assert.equal(userTaskLabel(bare), "Việc chưa cấp số");
  assert.equal(userTaskCode(bare), "Việc chưa cấp số");
  assert.equal(userTaskLabel(userTaskParts({ taskCode: null, title: "Cha" }, { title: "Con" })), "Con");
});

test("Tìm kiếm khớp cả mã TASK và mã cũ", () => {
  const item = { title: "Làm báo giá", taskCode: "TASK-0042" };
  assert.equal(matchesWorkItemQuery(item, "OGS-35", "ogs-35"), true);
  assert.equal(matchesWorkItemQuery(item, "OGS-35", "TASK-0042"), true);
  assert.equal(matchesWorkItemQuery(item, "OGS-35", "task-42"), true);
  assert.equal(matchesWorkItemQuery(item, "OGS-35", "báo giá"), true);
  assert.equal(matchesWorkItemQuery(item, "OGS-35", "TASK-0043"), false);
  assert.equal(matchesWorkItemQuery(item, "OGS-35", ""), true);
});
