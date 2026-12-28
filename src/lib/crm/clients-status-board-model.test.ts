import { test } from "node:test";
import assert from "node:assert/strict";
import { CLIENT_STATUS_MSG, type ClientStatusValue } from "./client-status-model";
import {
  KANBAN_CANCEL_STATUS,
  KANBAN_LANES,
  buildKanbanLanes,
  cancelReasonError,
  moveTargets,
  planKanbanMove,
  withStatusOverrides,
} from "./clients-status-board-model";

// OGS-357 — Kanban tab Danh sách: 5 cột theo mockup lấy từ 1 mảng cấu hình, luật kéo dùng lại luật trạng thái có sẵn.

const row = (n: number, status: ClientStatusValue) => ({ id: `c${n}`, name: `Khách ${n}`, code: `CUS${String(n).padStart(3, "0")}`, status });

test("5 cột đúng thứ tự mockup, không có cột Đã hủy (Q2 — sửa 1 mảng)", () => {
  assert.deepEqual(KANBAN_LANES, ["PITCHING", "NEGOTIATING", "ACTIVE", "PAUSED", "INACTIVE"]);
  assert.equal(KANBAN_CANCEL_STATUS, "CANCELLED");
});

test("buildKanbanLanes: khách đúng cột, trong cột theo mã CUS; khách Đã hủy không hiện; đổi mảng cột → đổi số cột", () => {
  const rows = [row(3, "PITCHING"), row(1, "PITCHING"), row(2, "NEGOTIATING"), row(4, "ACTIVE"), row(5, "INACTIVE"), row(6, "CANCELLED")];
  const lanes = buildKanbanLanes(rows);
  assert.deepEqual(
    lanes.map((l) => [l.status, l.cards.map((c) => c.code)]),
    [
      ["PITCHING", ["CUS001", "CUS003"]],
      ["NEGOTIATING", ["CUS002"]],
      ["ACTIVE", ["CUS004"]],
      ["PAUSED", []],
      ["INACTIVE", ["CUS005"]],
    ],
  );
  assert.equal(lanes.reduce((n, l) => n + l.cards.length, 0), 5);
  // Nếu Anna chốt 6 cột: chỉ thêm CANCELLED vào mảng.
  const six = buildKanbanLanes(rows, [...KANBAN_LANES, "CANCELLED"]);
  assert.equal(six.length, 6);
  assert.deepEqual(six[5].cards.map((c) => c.id), ["c6"]);
});

test("planKanbanMove: thả lại cột cũ → không làm gì; sang Đã hủy → hỏi lý do; còn lại → lưu (máy chủ kiểm luật Đang hoạt động)", () => {
  assert.equal(planKanbanMove("PITCHING", "PITCHING"), "none");
  assert.equal(planKanbanMove("PITCHING", "NEGOTIATING"), "save");
  assert.equal(planKanbanMove("NEGOTIATING", "ACTIVE"), "save");
  assert.equal(planKanbanMove("ACTIVE", "CANCELLED"), "askReason");
  assert.equal(planKanbanMove("CANCELLED", "CANCELLED"), "none");
});

test("cancelReasonError: bỏ trống / toàn khoảng trắng → không lưu được; quá 500 ký tự → lỗi; có lý do → được", () => {
  assert.equal(cancelReasonError(""), CLIENT_STATUS_MSG.cancelReasonRequired);
  assert.equal(cancelReasonError("   "), CLIENT_STATUS_MSG.cancelReasonRequired);
  assert.equal(cancelReasonError("x".repeat(501)), CLIENT_STATUS_MSG.cancelReasonTooLong);
  assert.equal(cancelReasonError("Khách dừng hợp tác"), null);
});

test("moveTargets (nút đổi trạng thái trên điện thoại): các cột khác cột hiện tại + Hủy", () => {
  assert.deepEqual(moveTargets("PITCHING"), ["NEGOTIATING", "ACTIVE", "PAUSED", "INACTIVE", "CANCELLED"]);
  assert.deepEqual(moveTargets("INACTIVE"), ["PITCHING", "NEGOTIATING", "ACTIVE", "PAUSED", "CANCELLED"]);
});

test("withStatusOverrides: thẻ vừa kéo hiện ở cột mới; bỏ ghi đè (lỗi lưu) → về cột cũ", () => {
  const rows = [row(1, "PITCHING"), row(2, "ACTIVE")];
  assert.equal(withStatusOverrides(rows, new Map()), rows);
  const moved = withStatusOverrides(rows, new Map([["c1", "NEGOTIATING" as const]]));
  assert.deepEqual(moved.map((r) => r.status), ["NEGOTIATING", "ACTIVE"]);
  assert.equal(moved[1], rows[1]);
  assert.deepEqual(buildKanbanLanes(moved)[1].cards.map((c) => c.id), ["c1"]);
});
