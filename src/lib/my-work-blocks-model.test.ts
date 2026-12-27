import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MY_WORK_BLOCKS,
  blockOf,
  groupByBlock,
  parseCollapsedBlocks,
  serializeCollapsedBlocks,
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
