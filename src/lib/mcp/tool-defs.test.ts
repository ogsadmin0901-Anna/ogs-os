import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TOOL_DEFS,
  ToolInputError,
  appendMarkdown,
  assertKnownArgs,
  assertStoryKeys,
  positionList,
  calendarRange,
  memoryNote,
  planMemoryWrite,
  changedFieldsText,
  ambiguousMessage,
  contextTarget,
  normalizeInstant,
  optLimit,
  optStatuses,
  optUsernames,
  vnYmd,
} from "./tool-defs";

const def = (name: string) => {
  const d = TOOL_DEFS.find((t) => t.name === name);
  assert.ok(d, `thiếu công cụ ${name}`);
  return d;
};

test("tool definitions are well-formed and unique", () => {
  const names = TOOL_DEFS.map((t) => t.name);
  assert.equal(new Set(names).size, names.length);
  for (const t of TOOL_DEFS) {
    assert.match(t.name, /^[a-z_]{3,40}$/);
    assert.ok(t.description.length > 20);
    assert.equal(t.inputSchema.type, "object");
    for (const key of t.inputSchema.required ?? []) assert.ok(key in t.inputSchema.properties, `${t.name}.${key}`);
  }
});

test("no tool deletes anything; only the known write tools are not read-only", () => {
  assert.equal(TOOL_DEFS.some((t) => /delete|remove|xoa/i.test(t.name)), false);
  assert.equal(TOOL_DEFS.some((t) => t.annotations.destructiveHint), false);
  const writers = TOOL_DEFS.filter((t) => !t.annotations.readOnlyHint).map((t) => t.name).sort();
  assert.deepEqual(writers, [
    "add_comment",
    "add_customer_activity",
    "add_customer_contact",
    "create_customer",
    "create_deal",
    "create_event",
    "create_task",
    "decide_stories",
    "save_discussion",
    "update_customer",
    "update_deal",
    "update_task",
    "write_memory",
  ]);
});

test("assertKnownArgs rejects unknown and missing arguments", () => {
  assert.doesNotThrow(() => assertKnownArgs(def("get_task"), { code: "EXC-1" }));
  assert.throws(() => assertKnownArgs(def("get_task"), { code: "EXC-1", force: true }), ToolInputError);
  assert.throws(() => assertKnownArgs(def("get_task"), {}), /Thiếu tham số: code/);
  assert.throws(() => assertKnownArgs(def("update_task"), { code: "EXC-1", repos: [] }), /Không nhận tham số: repos/);
  assert.throws(() => assertKnownArgs(def("get_task"), { code: "EXC-1", constructor: 1 }), /Không nhận tham số: constructor/);
});

test("optStatuses accepts one or many, case-insensitive", () => {
  assert.equal(optStatuses({}), undefined);
  assert.deepEqual(optStatuses({ status: "done" }), ["DONE"]);
  assert.deepEqual(optStatuses({ status: ["TODO", "todo", "IN_PROGRESS"] }), ["TODO", "IN_PROGRESS"]);
  assert.throws(() => optStatuses({ status: ["CLOSED"] }), ToolInputError);
});

test("optLimit clamps to max and rejects junk", () => {
  assert.equal(optLimit({}, 20, 50), 20);
  assert.equal(optLimit({ limit: 500 }, 20, 50), 50);
  assert.throws(() => optLimit({ limit: 0 }, 20, 50), ToolInputError);
  assert.throws(() => optLimit({ limit: "5" }, 20, 50), ToolInputError);
});

test("optUsernames trims, strips @, dedupes", () => {
  assert.deepEqual(optUsernames({ attendees: [" @binh.lt ", "binh.lt", "quyen"] }, "attendees", 30), ["binh.lt", "quyen"]);
  assert.throws(() => optUsernames({ attendees: "binh" }, "attendees", 30), ToolInputError);
});

test("normalizeInstant adds VN offset and seconds when missing", () => {
  assert.equal(normalizeInstant("2026-11-21T15:00", "start"), "2026-11-21T15:00:00+07:00");
  assert.equal(normalizeInstant("2026-11-21 15:00:30", "start"), "2026-11-21T15:00:30+07:00");
  assert.equal(normalizeInstant("2026-11-21T08:00:00Z", "start"), "2026-11-21T08:00:00Z");
  assert.equal(normalizeInstant("2026-11-21T15:00+07:00", "start"), "2026-11-21T15:00:00+07:00");
  assert.throws(() => normalizeInstant("3h chiều mai", "start"), ToolInputError);
});

test("calendarRange defaults to the next 7 days in VN time", () => {
  // 2026-11-20 18:30 UTC = 2026-11-21 01:30 giờ VN
  const now = new Date("2026-11-20T18:30:00Z");
  assert.equal(vnYmd(now), "2026-11-21");
  assert.deepEqual(calendarRange({}, now), { from: "2026-11-21", to: "2026-11-28" });
  assert.deepEqual(calendarRange({ from: "2026-12-01", to: "2026-12-03" }, now), { from: "2026-12-01", to: "2026-12-03" });
  assert.throws(() => calendarRange({ from: "mai" }, now), ToolInputError);
});

test("changedFieldsText names fields in Vietnamese", () => {
  assert.equal(changedFieldsText(["status", "assignee"]), "Sửa trạng thái, người làm");
});

test("planMemoryWrite: create needs folder + name, update defaults to append", () => {
  assert.deepEqual(planMemoryWrite({ folder_id: "mpj-1", name: "Quyết định.md", content: "- Chốt A" }), {
    kind: "create",
    folderId: "mpj-1",
    name: "Quyết định.md",
    content: "- Chốt A",
    note: "Tạo file qua Claude",
  });
  const upd = planMemoryWrite({ id: "f1", content: "- Chốt B", note: "Họp 20/11" });
  assert.deepEqual(upd, { kind: "update", id: "f1", mode: "append", content: "- Chốt B", note: "Họp 20/11 (qua Claude)" });
  assert.equal(planMemoryWrite({ id: "f1", content: "x", mode: "replace" }).kind, "update");
  assert.throws(() => planMemoryWrite({ content: "x", name: "a.md" }), /folder_id/);
  assert.throws(() => planMemoryWrite({ content: "x", folder_id: "f" }), /name/);
  assert.throws(() => planMemoryWrite({ id: "f1", content: "x", mode: "overwrite" }), ToolInputError);
  assert.throws(() => planMemoryWrite({ folder_id: "f", name: "a.md", content: "x", mode: "append" }), ToolInputError);
  assert.throws(() => planMemoryWrite({ id: "f1" }), /content/);
});

test("get_context + search_knowledge: read-only, get_context says when to call it", () => {
  assert.equal(def("get_context").annotations.readOnlyHint, true);
  assert.equal(def("search_knowledge").annotations.readOnlyHint, true);
  assert.match(def("get_context").description, /GỌI ĐẦU TIÊN/);
  assert.deepEqual(Object.keys(def("get_context").inputSchema.properties).sort(), ["product", "project", "task"]);
  assert.equal(def("get_context").inputSchema.required, undefined);
  assert.deepEqual(def("search_knowledge").inputSchema.required, ["q"]);
  assert.doesNotThrow(() => assertKnownArgs(def("search_knowledge"), { q: "giờ VN", role: "dev", limit: 5 }));
  assert.throws(() => assertKnownArgs(def("search_knowledge"), {}), /Thiếu tham số: q/);
  assert.throws(() => assertKnownArgs(def("get_context"), { space: "EXC" }), /Không nhận tham số: space/);
});

test("contextTarget: exactly one of project / product / task; task code upper-cased", () => {
  assert.deepEqual(contextTarget({ project: " Ra mắt " }), { kind: "project", value: "Ra mắt" });
  assert.deepEqual(contextTarget({ product: "Scoreboard" }), { kind: "product", value: "Scoreboard" });
  assert.deepEqual(contextTarget({ task: "exc-12" }), { kind: "task", value: "EXC-12" });
  assert.deepEqual(contextTarget({ task: "EXC-12", project: "" }), { kind: "task", value: "EXC-12" });
  assert.throws(() => contextTarget({}), /đúng 1 trong 3/);
  assert.throws(() => contextTarget({ project: "A", product: "B" }), /đúng 1 trong 3/);
  assert.throws(() => contextTarget({ task: "dự án A" }), /KEY-12/);
  assert.throws(() => contextTarget({ project: 5 }), ToolInputError);
});

test("ambiguousMessage lists at most 10 names", () => {
  const names = Array.from({ length: 12 }, (_, i) => `DA ${i + 1}`);
  const msg = ambiguousMessage("dự án", names);
  assert.match(msg, /^Có 12 dự án khớp: DA 1; /);
  assert.match(msg, /và 2 dự án khác\. Gọi lại/);
  assert.ok(!msg.includes("DA 11"));
});

test("appendMarkdown separates with one blank line; memoryNote is capped", () => {
  assert.equal(appendMarkdown("# A\n\nnội dung  \n\n", "- mới"), "# A\n\nnội dung\n\n- mới\n");
  assert.equal(appendMarkdown("", " - mới "), "- mới\n");
  assert.equal([...memoryNote("x".repeat(400), "Sửa")].length, 300);
});

test("discussion tools: voice instructions, required args, list is read-only", () => {
  const save = def("save_discussion");
  assert.match(save.description, /get_context/);
  assert.match(save.description, /"chốt"/);
  assert.match(save.description, /chỉ số \+ tiêu đề/);
  assert.match(def("decide_stories").description, /xác nhận TRƯỚC khi gọi/);
  assert.deepEqual(save.inputSchema.required, ["title", "summary", "stories"]);
  assert.deepEqual(def("decide_stories").inputSchema.required, ["session_id"]);
  assert.equal(def("list_discussions").annotations.readOnlyHint, true);
  assert.equal(def("list_discussions").inputSchema.required, undefined);
  assert.doesNotThrow(() => assertKnownArgs(def("decide_stories"), { session_id: "d1", add: [1], drop: [2] }));
  assert.throws(() => assertKnownArgs(def("decide_stories"), { session_id: "d1", numbers: [1] }), /Không nhận tham số: numbers/);
  assert.throws(() => assertKnownArgs(save, { title: "T", summary: "S" }), /Thiếu tham số: stories/);
});

test("positionList: integers 1..15 (numeric strings ok), deduped; junk rejected", () => {
  assert.deepEqual(positionList({}, "add"), []);
  assert.deepEqual(positionList({ add: [3, "1", 3, " 4 "] }, "add"), [3, 1, 4]);
  assert.throws(() => positionList({ add: 2 }, "add"), /danh sách số/);
  assert.throws(() => positionList({ add: [0] }, "add"), /từ 1 đến 15/);
  assert.throws(() => positionList({ add: [16] }, "add"), ToolInputError);
  assert.throws(() => positionList({ add: [1.5] }, "add"), ToolInputError);
  assert.throws(() => positionList({ add: ["một"] }, "add"), ToolInputError);
});

test("assertStoryKeys rejects unknown keys inside stories", () => {
  assert.doesNotThrow(() => assertStoryKeys({ stories: [{ title: "a", story: "b", acceptance: ["c"], priority: "LOW" }] }));
  assert.throws(() => assertStoryKeys({ stories: [{ title: "a", points: 3 }] }), /US số 1: không nhận points/);
  assert.throws(() => assertStoryKeys({ stories: ["a"] }), /US số 1 phải là object/);
  assert.throws(() => assertStoryKeys({ stories: "a" }), ToolInputError);
});
