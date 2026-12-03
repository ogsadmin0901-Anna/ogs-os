import { test } from "node:test";
import assert from "node:assert/strict";
import { assignerOf, followAssignment, isTakeoverRow, type AssignmentRow } from "./assignment-chain";
import { pickAssignedBy } from "./direct-work-model";
import { directAssignBlockReason } from "./direct-assign";

// Người / bot dùng trong các ca: thang (người), po (bot PO), dev2 / dev3 / dev4 (bot Dev).
const person = (id: string, isBot: boolean) => ({ id, user: { username: id, name: id.toUpperCase(), isBot } });
const thang = person("thang", false);
const lan = person("lan", false);
const po = person("po", true);
const DEV = new Set(["dev2", "dev3", "dev4"]);

/** Dòng lịch sử: `by` đổi người làm từ `oldValue` sang `newValue`. */
function row(by: { id: string; user: AssignmentRow["user"] }, oldValue: string | null, newValue: string | null): AssignmentRow {
  return { userId: by.id, user: by.user, oldValue, newValue };
}
const dev = (id: string) => person(id, true);

test("isTakeoverRow: bot Dev tự nhận từ 1 bot Dev khác; người / bot PO / tự giao cho người khác thì không", () => {
  assert.equal(isTakeoverRow(row(dev("dev3"), "dev2", "dev3"), DEV), true);
  assert.equal(isTakeoverRow(row(thang, "dev2", "dev3"), DEV), false, "người đổi người làm");
  assert.equal(isTakeoverRow(row(po, "dev2", "po"), DEV), false, "bot không phải Dev");
  assert.equal(isTakeoverRow(row(dev("dev3"), "lan", "dev3"), DEV), false, "người làm cũ là người");
  assert.equal(isTakeoverRow(row(dev("dev3"), "dev2", "dev4"), DEV), false, "giao cho bot khác, không phải tự nhận");
  assert.equal(isTakeoverRow(row(dev("dev3"), null, "dev3"), DEV), false, "chưa có người làm cũ");
  assert.equal(isTakeoverRow({ newValue: "dev3", user: dev("dev3").user }, DEV), false, "dòng thiếu userId / oldValue (dữ liệu cũ)");
});

test("người giao dev-2, dev-3 nhận thay → người giao vẫn là người (assigner human, assignedBy = người đó)", () => {
  const rows = [row(dev("dev3"), "dev2", "dev3"), row(thang, null, "dev2")];
  assert.equal(assignerOf(rows, "dev3", DEV, null), "human");
  assert.deepEqual(pickAssignedBy(rows, "dev3", DEV), { username: "thang", name: "THANG" });
  // Không đánh dấu bot Dev (luật cũ) → lần nhận thay là "bot giao", không tìm được người giao.
  assert.equal(assignerOf(rows, "dev3", new Set(), null), "bot");
  assert.equal(pickAssignedBy(rows, "dev3"), null);
});

test("bot PO giao dev-2, dev-3 nhận thay → người giao là bot", () => {
  const rows = [row(dev("dev3"), "dev2", "dev3"), row(po, null, "dev2")];
  assert.equal(assignerOf(rows, "dev3", DEV, { isBot: false }), "bot");
  // assignedBy chỉ tính người thật: bot PO giao → tìm tiếp lần cũ hơn, không có → null.
  assert.equal(pickAssignedBy(rows, "dev3", DEV), null);
});

test("nhiều lần nhận thay nối nhau: người → dev-2 → dev-3 → dev-4 lần về người", () => {
  const rows = [
    row(dev("dev4"), "dev3", "dev4"),
    row(dev("dev3"), "dev2", "dev3"),
    row(lan, "thang", "dev2"),
    row(thang, null, "thang"),
  ];
  assert.equal(followAssignment(rows, "dev4", DEV)?.userId, "lan");
  assert.equal(assignerOf(rows, "dev4", DEV, null), "human");
  assert.deepEqual(pickAssignedBy(rows, "dev4", DEV), { username: "lan", name: "LAN" });
});

test("lần giao mới hơn lần nhận thay thắng: người giao lại thẳng cho dev-3 sau khi dev-3 đã nhận thay", () => {
  const rows = [row(lan, "thang", "dev3"), row(thang, "dev3", "thang"), row(dev("dev3"), "dev2", "dev3"), row(po, null, "dev2")];
  assert.equal(assignerOf(rows, "dev3", DEV, null), "human");
  assert.deepEqual(pickAssignedBy(rows, "dev3", DEV), { username: "lan", name: "LAN" });
});

test("không có lịch sử → người tạo việc; không có người tạo → missing", () => {
  assert.equal(assignerOf([], "dev3", DEV, { isBot: false }), "human");
  assert.equal(assignerOf([], "dev3", DEV, { isBot: true }), "bot");
  assert.equal(assignerOf([], "dev3", DEV, null), "missing");
  // Nhận thay mà lịch sử cũ hơn bị cắt (không thấy ai giao dev-2) → coi như không có dòng → người tạo.
  assert.equal(assignerOf([row(dev("dev3"), "dev2", "dev3")], "dev3", DEV, { isBot: false }), "human");
});

test("sau khi nhận thay, bot mới nhận thẳng vào code được (null → ai:dang-code qua directAssignFacts)", () => {
  const rows = [row(dev("dev3"), "dev2", "dev3"), row(thang, null, "dev2")];
  const facts = { isAssignee: true, isEpic: false, plan: { planState: null, parentPlanState: null }, assigner: assignerOf(rows, "dev3", DEV, null) };
  assert.equal(facts.assigner, "human");
  assert.equal(directAssignBlockReason(facts), null);
  // Bot cũ (dev-2) không còn là người làm → bị chặn.
  assert.match(directAssignBlockReason({ ...facts, isAssignee: false }) ?? "", /người làm/);
});
