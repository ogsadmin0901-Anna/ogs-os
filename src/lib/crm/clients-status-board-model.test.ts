import { test } from "node:test";
import assert from "node:assert/strict";
import { CLIENT_STATUS_MSG, type ClientStatusValue } from "./client-status-model";
import {
  KANBAN_CANCEL_STATUS,
  KANBAN_LANES,
  buildKanbanLanes,
  cancelReasonError,
  laneDropStatus,
  moveTargets,
  planKanbanMove,
  withStatusOverrides,
} from "./clients-status-board-model";

// OGS-357 — Kanban tab Danh sách: 5 cột theo mockup lấy từ 1 mảng cấu hình, luật kéo dùng lại luật trạng thái có sẵn.
// OGS-378 — cột thứ 4 gộp Tạm hoãn / Đã hủy: thẻ Đã hủy không ẩn, đếm chung; thả vào cột = Tạm hoãn.

const row = (n: number, status: ClientStatusValue) => ({ id: `c${n}`, name: `Khách ${n}`, code: `CUS${String(n).padStart(3, "0")}`, status });

test("AC1: 5 cột đúng thứ tự — Đang chào dịch vụ · Đang đàm phán HĐ · Đang hoạt động · Tạm hoãn / Đã hủy · Đã kết thúc", () => {
  assert.deepEqual(
    KANBAN_LANES.map((l) => l.statuses),
    [["PITCHING"], ["NEGOTIATING"], ["ACTIVE"], ["PAUSED", "CANCELLED"], ["INACTIVE"]],
  );
  assert.deepEqual(
    KANBAN_LANES.map((l) => l.dropStatus),
    ["PITCHING", "NEGOTIATING", "ACTIVE", "PAUSED", "INACTIVE"],
  );
  assert.equal(new Set(KANBAN_LANES.map((l) => l.key)).size, 5);
  assert.equal(KANBAN_CANCEL_STATUS, "CANCELLED");
});

test("AC2: 2 khách Tạm hoãn + 1 khách Đã hủy → cột Tạm hoãn / Đã hủy đếm 3, thẻ Đã hủy vẫn hiện; không thẻ nào bị ẩn", () => {
  const rows = [
    row(3, "PITCHING"),
    row(1, "PITCHING"),
    row(2, "NEGOTIATING"),
    row(4, "ACTIVE"),
    row(5, "INACTIVE"),
    row(8, "PAUSED"),
    row(6, "CANCELLED"),
    row(7, "PAUSED"),
  ];
  const lanes = buildKanbanLanes(rows);
  assert.deepEqual(
    lanes.map((l) => [l.key, l.cards.map((c) => c.code)]),
    [
      ["PITCHING", ["CUS001", "CUS003"]],
      ["NEGOTIATING", ["CUS002"]],
      ["ACTIVE", ["CUS004"]],
      ["PAUSED_CANCELLED", ["CUS006", "CUS007", "CUS008"]],
      ["INACTIVE", ["CUS005"]],
    ],
  );
  assert.equal(lanes[3].cards.length, 3);
  assert.deepEqual(lanes[3].cards.map((c) => c.status), ["CANCELLED", "PAUSED", "PAUSED"]);
  assert.equal(lanes.reduce((n, l) => n + l.cards.length, 0), rows.length);
});

test("planKanbanMove: thả lại cột cũ → không làm gì; sang Đã hủy → hỏi lý do; còn lại → lưu (máy chủ kiểm luật Đang hoạt động)", () => {
  assert.equal(planKanbanMove("PITCHING", "PITCHING"), "none");
  assert.equal(planKanbanMove("PITCHING", "NEGOTIATING"), "save");
  assert.equal(planKanbanMove("NEGOTIATING", "ACTIVE"), "save");
  assert.equal(planKanbanMove("ACTIVE", "CANCELLED"), "askReason");
  assert.equal(planKanbanMove("CANCELLED", "CANCELLED"), "none");
  assert.equal(planKanbanMove("ACTIVE", null), "none");
});

test("AC3/AC4: thả vào cột Tạm hoãn / Đã hủy = Tạm hoãn; thẻ Đã hủy / Tạm hoãn thả lại chính cột đó → không đổi; vùng Hủy → hỏi lý do", () => {
  const paused = KANBAN_LANES[3];
  // Thẻ đang hoạt động → lưu Tạm hoãn, không hỏi lý do.
  assert.equal(laneDropStatus("ACTIVE", paused), "PAUSED");
  assert.equal(planKanbanMove("ACTIVE", laneDropStatus("ACTIVE", paused)), "save");
  // Thẻ Đã hủy / Tạm hoãn thả lại chính cột của nó → không đổi gì (G3).
  assert.equal(laneDropStatus("CANCELLED", paused), null);
  assert.equal(planKanbanMove("CANCELLED", laneDropStatus("CANCELLED", paused)), "none");
  assert.equal(planKanbanMove("PAUSED", laneDropStatus("PAUSED", paused)), "none");
  // Thẻ Đã hủy kéo sang cột khác → lưu trạng thái cột đó (luật chuyển giữ nguyên).
  assert.equal(laneDropStatus("CANCELLED", KANBAN_LANES[0]), "PITCHING");
  assert.equal(planKanbanMove("CANCELLED", "PITCHING"), "save");
  // Vùng Hủy: bắt nhập lý do; lưu xong thẻ Đã hủy nằm ở cột Tạm hoãn / Đã hủy.
  assert.equal(planKanbanMove("ACTIVE", KANBAN_CANCEL_STATUS), "askReason");
  const after = buildKanbanLanes(withStatusOverrides([row(1, "ACTIVE")], new Map([["c1", KANBAN_CANCEL_STATUS]])));
  assert.deepEqual(after[3].cards.map((c) => [c.id, c.status]), [["c1", "CANCELLED"]]);
  assert.equal(after[2].cards.length, 0);
});

test("cancelReasonError: bỏ trống / toàn khoảng trắng → không lưu được; quá 500 ký tự → lỗi; có lý do → được", () => {
  assert.equal(cancelReasonError(""), CLIENT_STATUS_MSG.cancelReasonRequired);
  assert.equal(cancelReasonError("   "), CLIENT_STATUS_MSG.cancelReasonRequired);
  assert.equal(cancelReasonError("x".repeat(501)), CLIENT_STATUS_MSG.cancelReasonTooLong);
  assert.equal(cancelReasonError("Khách dừng hợp tác"), null);
});

test("moveTargets (nút đổi trạng thái trên điện thoại): các cột khác cột hiện tại + Hủy; thẻ Đã hủy chọn được Tạm hoãn (G3)", () => {
  assert.deepEqual(moveTargets("PITCHING"), ["NEGOTIATING", "ACTIVE", "PAUSED", "INACTIVE", "CANCELLED"]);
  assert.deepEqual(moveTargets("INACTIVE"), ["PITCHING", "NEGOTIATING", "ACTIVE", "PAUSED", "CANCELLED"]);
  assert.deepEqual(moveTargets("PAUSED"), ["PITCHING", "NEGOTIATING", "ACTIVE", "INACTIVE", "CANCELLED"]);
  assert.deepEqual(moveTargets("CANCELLED"), ["PITCHING", "NEGOTIATING", "ACTIVE", "PAUSED", "INACTIVE"]);
});

test("withStatusOverrides: thẻ vừa kéo hiện ở cột mới; bỏ ghi đè (lỗi lưu) → về cột cũ", () => {
  const rows = [row(1, "PITCHING"), row(2, "ACTIVE")];
  assert.equal(withStatusOverrides(rows, new Map()), rows);
  const moved = withStatusOverrides(rows, new Map([["c1", "NEGOTIATING" as const]]));
  assert.deepEqual(moved.map((r) => r.status), ["NEGOTIATING", "ACTIVE"]);
  assert.equal(moved[1], rows[1]);
  assert.deepEqual(buildKanbanLanes(moved)[1].cards.map((c) => c.id), ["c1"]);
});
