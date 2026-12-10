// node:test — chạy: npx tsx --test src/lib/assignee-manager-badge.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { assigneePairTitle, managerBadge, shortPersonName } from "./assignee-manager-badge";

const thang = { id: "u1", name: "Đặng Trần Thắng" };
const hung = { id: "u2", name: "Nguyễn Văn Hùng" };
const bot = { id: "b1", name: "Agent Dev" };

test("PIC là bot + có người phụ trách → vẽ người phụ trách", () => {
  assert.deepEqual(managerBadge({ assignee: bot, manager: thang, assigneeIsBot: true }), thang);
});

test("người phụ trách khác PIC (người thật) → vẽ", () => {
  assert.deepEqual(managerBadge({ assignee: hung, manager: thang }), thang);
});

test("cùng người / không có người phụ trách / chưa giao PIC → giữ 1 avatar", () => {
  assert.equal(managerBadge({ assignee: thang, manager: thang }), null);
  assert.equal(managerBadge({ assignee: bot, manager: null, assigneeIsBot: true }), null);
  assert.equal(managerBadge({ assignee: null, manager: thang }), null);
  assert.equal(managerBadge({ assignee: undefined, manager: undefined }), null);
});

test("tên ngắn = chữ cuối", () => {
  assert.equal(shortPersonName("Đặng Trần Thắng"), "Thắng");
  assert.equal(shortPersonName("  Quyên  "), "Quyên");
  assert.equal(shortPersonName(""), "");
  assert.equal(shortPersonName(null), "");
});

test("tooltip cặp avatar", () => {
  assert.equal(assigneePairTitle({ assignee: bot, manager: thang, assigneeIsBot: true }), "Người làm: Agent Dev · Người phụ trách: Đặng Trần Thắng");
  assert.equal(assigneePairTitle({ assignee: thang, manager: thang }), "Đặng Trần Thắng");
  assert.equal(assigneePairTitle({ assignee: null, manager: thang }), undefined);
  // Bản theo ngôn ngữ (OGS-73): màn hình truyền cách ghép chữ.
  assert.equal(assigneePairTitle({ assignee: bot, manager: thang, assigneeIsBot: true }, (a, m) => `Assignee: ${a} · Owner: ${m}`), "Assignee: Agent Dev · Owner: Đặng Trần Thắng");
});
