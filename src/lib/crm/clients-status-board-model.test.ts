import { test } from "node:test";
import assert from "node:assert/strict";
import { buildStatusBoard, NO_PROFILE_STATUS_KEY, pickStatusColumn, type StatusBoardCustomer, type StatusBoardStatus } from "./clients-status-board-model";

const statuses: StatusBoardStatus[] = [
  { id: "s-cancel", name: "Cancel", color: "#ef4444", order: 6, active: true },
  { id: "s-pitch", name: "Pitching", color: "#3b82f6", order: 0, active: true },
  { id: "s-deal", name: "Dealing contract", color: null, order: 1, active: true },
  { id: "s-sign", name: "Sign off", color: null, order: 2, active: true },
  { id: "s-active", name: "Active", color: null, order: 3, active: true },
  { id: "s-inactive", name: "Inactive/ Closed", color: null, order: 4, active: true },
  { id: "s-pending", name: "Pending", color: null, order: 5, active: true },
  { id: "s-old", name: "Cũ", color: null, order: 7, active: false },
];

const cus = (n: number, profileStatusId: string | null): StatusBoardCustomer => ({
  id: `c${n}`,
  name: `Khách ${n}`,
  code: `CUS${String(n).padStart(3, "0")}`,
  profileStatusId,
  picName: null,
});

// 17 khách như ca Anna nêu: có khách ở Pitching / Dealing contract / Sign off / Active, 1 khách chưa có trạng thái, 1 khách ở trạng thái lạ.
const customers: StatusBoardCustomer[] = [
  cus(3, "s-pitch"), cus(1, "s-pitch"), cus(2, "s-pitch"),
  cus(4, "s-deal"), cus(5, "s-deal"),
  cus(6, "s-sign"),
  cus(7, "s-active"), cus(8, "s-active"), cus(9, "s-active"), cus(10, "s-active"), cus(11, "s-active"),
  cus(12, "s-pending"),
  cus(13, "s-cancel"),
  cus(14, "s-inactive"),
  cus(15, null),
  cus(16, "s-xoa-roi"),
  cus(17, "s-active"),
];

test("buildStatusBoard: tổng số đầu các cột = số khách (AC1)", () => {
  const board = buildStatusBoard(statuses, customers);
  assert.equal(board.total, 17);
  assert.equal(board.columns.reduce((n, c) => n + c.customers.length, 0), 17);
});

test("buildStatusBoard: cột theo thứ tự danh mục, mỗi khách đúng cột", () => {
  const board = buildStatusBoard(statuses, customers);
  assert.deepEqual(board.columns.map((c) => c.key), ["s-pitch", "s-deal", "s-sign", "s-active", "s-inactive", "s-pending", "s-cancel", NO_PROFILE_STATUS_KEY]);
  assert.deepEqual(board.columns[0].customers.map((c) => c.code), ["CUS001", "CUS002", "CUS003"]);
  assert.equal(board.columns.find((c) => c.key === "s-active")?.customers.length, 6);
});

test("buildStatusBoard: khách chưa có / trạng thái lạ → cột Chưa có trạng thái ở cuối", () => {
  const last = buildStatusBoard(statuses, customers).columns.at(-1);
  assert.equal(last?.key, NO_PROFILE_STATUS_KEY);
  assert.equal(last?.name, null);
  assert.deepEqual(last?.customers.map((c) => c.id), ["c15", "c16"]);
});

test("buildStatusBoard: không có khách thiếu trạng thái → không hiện cột Chưa có trạng thái", () => {
  const board = buildStatusBoard(statuses, customers.filter((c) => c.profileStatusId && c.profileStatusId !== "s-xoa-roi"));
  assert.ok(!board.columns.some((c) => c.key === NO_PROFILE_STATUS_KEY));
});

test("buildStatusBoard: trạng thái đang dùng mà trống vẫn có cột; ngừng dùng chỉ hiện khi còn khách", () => {
  const empty = buildStatusBoard(statuses, []);
  assert.equal(empty.columns.length, 7);
  assert.ok(empty.columns.every((c) => c.customers.length === 0));
  const withOld = buildStatusBoard(statuses, [cus(1, "s-old")]);
  assert.deepEqual(withOld.columns.at(-1)?.key, "s-old");
});

test("pickStatusColumn: ưu tiên cột đã bấm, không thì cột đầu có khách", () => {
  const board = buildStatusBoard(statuses, [cus(1, "s-sign")]);
  assert.equal(pickStatusColumn(board.columns, null), "s-sign");
  assert.equal(pickStatusColumn(board.columns, "s-pitch"), "s-pitch");
  assert.equal(pickStatusColumn(board.columns, "khong-co"), "s-sign");
  assert.equal(pickStatusColumn(buildStatusBoard(statuses, []).columns, null), "s-pitch");
  assert.equal(pickStatusColumn([], null), null);
});
