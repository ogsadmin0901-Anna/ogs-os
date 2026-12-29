import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MY_WORK_BLOCKS,
  NOTICE_PREVIEW_LIMIT,
  areaBlockKey,
  areaBlockOfKey,
  areaWorkBlocks,
  blockOf,
  groupByBlock,
  noticePreview,
  noticesOpenByDefault,
  parseCollapsedBlocks,
  serializeCollapsedBlocks,
  splitOpenDone,
  toggleCollapsedBlock,
} from "./my-work-blocks-model";

const TODAY = "2026-12-27";

interface E {
  id: string;
  title: string;
  workspace: string | null;
  area?: string | null;
  customer: { id: string } | null;
  space?: { key: string } | null;
  deadline: string | null;
  deadlineTime: string | null;
  priority: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
}

let seq = 0;
function e(over: Partial<E> = {}): E {
  seq += 1;
  return {
    id: `w${seq}`,
    title: `Việc ${seq}`,
    workspace: "ai_os",
    customer: null,
    space: { key: "OGS" },
    deadline: null,
    deadlineTime: null,
    priority: "MEDIUM",
    ...over,
  };
}

test("blockOf: theo luật Không gian OGS-243", () => {
  assert.equal(blockOf(e({ workspace: "client", customer: { id: "c1" } })), "client");
  assert.equal(blockOf(e({ workspace: "client", customer: null })), "client", "việc Khách hàng chưa gắn khách");
  assert.equal(blockOf(e({ workspace: "finance_legal", area: "CLIENTS", customer: { id: "c1" } })), "client", "Tài chính gắn khách");
  assert.equal(blockOf(e({ workspace: "finance_legal", area: "FINANCE" })), "fin");
  assert.equal(blockOf(e({ workspace: "finance_legal" })), "fin");
  assert.equal(blockOf(e({ workspace: "people" })), "people");
  assert.equal(blockOf(e({ workspace: "ai_os", area: "INTERNAL", space: { key: "PEP" } })), "people", "việc OS ở space People");
  assert.equal(blockOf(e({ workspace: "ai_os" })), "os");
  assert.equal(blockOf(e({ workspace: "business", space: { key: "PRJ" } })), "os", "việc OS cũ ở space dự án khác");
  assert.equal(blockOf(e({ workspace: null, space: null })), "os", "chưa có Không gian");
});

test("groupByBlock: thứ tự FIN → Client → People → OS, khối trống bị bỏ, tổng = số việc", () => {
  const list = [
    e({ workspace: "ai_os" }),
    e({ workspace: "client", customer: { id: "c1" } }),
    e({ workspace: "client", customer: { id: "c2" } }),
    e({ workspace: "finance_legal" }),
    e({ workspace: null, space: null }),
  ];
  const groups = groupByBlock(list, TODAY);
  assert.deepEqual(groups.map((g) => g.block), ["fin", "client", "os"]);
  assert.deepEqual(groups.map((g) => g.entries.length), [1, 2, 2]);
  assert.equal(groups.reduce((n, g) => n + g.entries.length, 0), list.length);
  assert.deepEqual(groupByBlock([], TODAY), []);
});

test("groupByBlock: trong khối quá hạn → hôm nay → gần → xa → không hạn", () => {
  const none = e({ title: "không hạn" });
  const far = e({ title: "xa", deadline: "2027-02-01" });
  const near = e({ title: "gần", deadline: "2026-12-30" });
  const today = e({ title: "hôm nay", deadline: TODAY });
  const overdueOld = e({ title: "quá hạn lâu", deadline: "2026-12-01" });
  const overdue = e({ title: "quá hạn", deadline: "2026-12-20" });
  const [group] = groupByBlock([none, far, near, today, overdue, overdueOld], TODAY);
  assert.deepEqual(group.entries.map((x) => x.title), ["quá hạn lâu", "quá hạn", "hôm nay", "gần", "xa", "không hạn"]);
});

test("groupByBlock: không đổi mảng gốc", () => {
  const list = [e({ deadline: "2027-01-05" }), e({ deadline: "2026-12-28" })];
  const before = list.map((x) => x.id);
  groupByBlock(list, TODAY);
  assert.deepEqual(list.map((x) => x.id), before);
});

test("gập / mở: đọc chuỗi đã lưu an toàn, lưu theo thứ tự khối", () => {
  assert.deepEqual(parseCollapsedBlocks(null), []);
  assert.deepEqual(parseCollapsedBlocks("hỏng"), []);
  assert.deepEqual(parseCollapsedBlocks('{"a":1}'), []);
  assert.deepEqual(parseCollapsedBlocks('["os","lạ","fin","os"]'), ["fin", "os"]);
  assert.equal(serializeCollapsedBlocks(["os", "fin", "os"]), '["fin","os"]');
  assert.deepEqual(parseCollapsedBlocks(serializeCollapsedBlocks([...MY_WORK_BLOCKS])), [...MY_WORK_BLOCKS]);
  assert.deepEqual(toggleCollapsedBlock([], "people"), ["people"]);
  assert.deepEqual(toggleCollapsedBlock(["fin", "people"], "people"), ["fin"]);
  assert.deepEqual(toggleCollapsedBlock(["os"], "client"), ["client", "os"]);
});

test("khoá khối chung: area:<khối> ↔ khối, khoá kiểu nhóm khác → null", () => {
  for (const block of MY_WORK_BLOCKS) assert.equal(areaBlockOfKey(areaBlockKey(block)), block);
  assert.equal(areaBlockOfKey("space:client"), null);
  assert.equal(areaBlockOfKey("area:lạ"), null);
});

test("areaWorkBlocks: dạng khối chung — thứ tự, xếp theo hạn, số Hoàn thành / tổng / quá hạn", () => {
  const now = new Date("2026-12-27T03:00:00Z");
  const row = (over: Partial<E> & { status: "TODO" | "DONE" }) => ({ ...e(over), assignee: null, customer: null, status: over.status });
  const list = [
    row({ workspace: "ai_os", title: "OS không hạn", status: "TODO" }),
    row({ workspace: "ai_os", title: "OS quá hạn", deadline: "2026-12-20", status: "TODO" }),
    row({ workspace: "ai_os", title: "OS xong", deadline: TODAY, status: "DONE" }),
    row({ workspace: "finance_legal", title: "FIN", deadline: "2027-01-03", status: "TODO" }),
  ];
  const blocks = areaWorkBlocks(list, { today: TODAY, now });
  assert.deepEqual(blocks.map((b) => [b.key, b.kind, b.area]), [["area:fin", "area", "fin"], ["area:os", "area", "os"]]);
  assert.deepEqual(blocks[1].entries.map((x) => x.title), ["OS quá hạn", "OS xong", "OS không hạn"]);
  assert.deepEqual({ done: blocks[1].done, total: blocks[1].total, overdue: blocks[1].overdue }, { done: 1, total: 3, overdue: 1 });
  assert.equal(blocks.reduce((n, b) => n + b.total, 0), list.length);
});

// ---------- OGS-315 ----------

const rows = [
  { id: "a", status: "DONE" },
  { id: "b", status: "TODO" },
  { id: "c", status: "CANCELLED" },
  { id: "d", status: "IN_PROGRESS" },
  { id: "e", status: "DONE" },
];

test("OGS-315 AC5: ô Tất cả — việc mở trên (giữ thứ tự), việc xong gom riêng", () => {
  const { open, done } = splitOpenDone(rows, "all");
  assert.deepEqual(open.map((r) => r.id), ["b", "d"]);
  assert.deepEqual(done.map((r) => r.id), ["a", "c", "e"]);
});

test("OGS-315: ô khác Tất cả không gom (Hoàn thành hiện thẳng việc xong)", () => {
  for (const status of ["open", "done", "overdue", "cancelled", "archived"] as const) {
    const { open, done } = splitOpenDone(rows, status);
    assert.equal(open.length, rows.length);
    assert.equal(done.length, 0);
  }
});

test("OGS-315: khối không có việc xong → không có dòng Đã xong", () => {
  assert.equal(splitOpenDone([{ status: "TODO" }], "all").done.length, 0);
});

test("OGS-315 AC6: 5 thông báo → hiện 3 + còn 2; mở rộng → đủ 5", () => {
  const list = [1, 2, 3, 4, 5];
  assert.equal(NOTICE_PREVIEW_LIMIT, 3);
  assert.deepEqual(noticePreview(list, false), { shown: [1, 2, 3], hidden: 2 });
  assert.deepEqual(noticePreview(list, true), { shown: list, hidden: 0 });
  assert.deepEqual(noticePreview([1, 2, 3], false), { shown: [1, 2, 3], hidden: 0 });
});

test("OGS-315 AC6: 0 thông báo chưa đọc → khối gập; lỗi tải → mở", () => {
  assert.equal(noticesOpenByDefault([]), false);
  assert.equal(noticesOpenByDefault([1]), true);
  assert.equal(noticesOpenByDefault(null), true);
});

test("OGS-355: việc General vào khối General (sau OS); không có việc General thì vẫn 4 khối như cũ", () => {
  assert.equal(blockOf(e({ workspace: "general", area: "GENERAL", space: { key: "GEN" } })), "general");
  assert.equal(MY_WORK_BLOCKS[MY_WORK_BLOCKS.length - 1], "general");
  const groups = groupByBlock([e({ workspace: "general", area: "GENERAL" }), e({ workspace: "ai_os" })], "2026-12-29");
  assert.deepEqual(groups.map((g) => g.block), ["os", "general"]);
  assert.deepEqual(groupByBlock([e({ workspace: "ai_os" })], "2026-12-29").map((g) => g.block), ["os"]);
});
