// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/lib/work-item-compact-form-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  COMPACT_DETAIL_FIELD_KEYS,
  COMPACT_HIDDEN_FIELD_KEYS,
  compactAssignee,
  compactDetailFields,
  compactFormActive,
  isCompactWorkItem,
} from "./work-item-compact-form-model";

const human = { isAgent: false };
const agent = { isAgent: true };
const CRM = { type: "CRM" };
const SCRUM = { type: "SCRUM" };

test("isCompactWorkItem: Task ở space CRM (Clients) luôn gọn — có / không người làm, người hay agent", () => {
  assert.equal(isCompactWorkItem({ typeName: "Task" }, CRM, human), true);
  assert.equal(isCompactWorkItem({ typeName: "Task" }, CRM, agent), true);
  assert.equal(isCompactWorkItem({ typeName: "Task" }, CRM, null), true);
});

test("isCompactWorkItem: Task ở space khác — gọn khi người làm là người thật, đủ khi agent / chưa giao", () => {
  assert.equal(isCompactWorkItem({ typeName: "Task" }, SCRUM, human), true);
  assert.equal(isCompactWorkItem({ typeName: "Task" }, SCRUM, agent), false);
  assert.equal(isCompactWorkItem({ typeName: "Task" }, SCRUM, null), false);
  assert.equal(isCompactWorkItem({ typeName: "Task" }, null, null), false);
});

test("isCompactWorkItem: chỉ loại Task — Story / Bug / Epic / Deal / Subtask luôn đầy đủ", () => {
  for (const typeName of ["Story", "User Story", "Bug", "Epic", "Deal", "Subtask", "", null, undefined]) {
    assert.equal(isCompactWorkItem({ typeName }, CRM, human), false, String(typeName));
  }
  assert.equal(isCompactWorkItem({ typeName: "task" }, SCRUM, human), true);
});

test("compactAssignee: theo danh sách người, rồi người làm ban đầu, còn lại coi là người thật", () => {
  const people = [{ id: "u1", isAgent: false }, { id: "bot", isAgent: true }];
  assert.equal(compactAssignee("", people), null);
  assert.equal(compactAssignee(null, people), null);
  assert.deepEqual(compactAssignee("bot", people), { isAgent: true });
  assert.deepEqual(compactAssignee("u1", people), { isAgent: false });
  assert.deepEqual(compactAssignee("bot2", people, { id: "bot2", isAgent: true }), { isAgent: true });
  assert.deepEqual(compactAssignee("x", [], { id: "bot2", isAgent: true }), { isAgent: false });
});

test("compactAssignee + isCompactWorkItem: đổi người làm agent ↔ người thật đổi form ngay", () => {
  const people = [{ id: "thu-trang", isAgent: false }, { id: "agent-dev", isAgent: true }];
  assert.equal(isCompactWorkItem({ typeName: "Task" }, SCRUM, compactAssignee("agent-dev", people)), false);
  assert.equal(isCompactWorkItem({ typeName: "Task" }, SCRUM, compactAssignee("thu-trang", people)), true);
});

test("compactFormActive: Admin bấm Hiện trường nâng cao → hiện đủ", () => {
  assert.equal(compactFormActive(true, false), true);
  assert.equal(compactFormActive(true, true), false);
  assert.equal(compactFormActive(false, false), false);
});

test("compactDetailFields: giữ đúng thứ tự spec, bỏ ô Scrum / agent, giữ ô tuỳ chỉnh ở cuối", () => {
  type F = { fieldKey: string; custom?: boolean };
  const fields: F[] = [
    { fieldKey: "sys:status" }, { fieldKey: "sys:priority" }, { fieldKey: "sys:assignee" }, { fieldKey: "sys:manager" },
    { fieldKey: "sys:reporter" }, { fieldKey: "sys:project" }, { fieldKey: "sys:epic" }, { fieldKey: "sys:projectTargets" },
    { fieldKey: "sys:itemProduct" }, { fieldKey: "sys:estimate" }, { fieldKey: "sys:points" }, { fieldKey: "sys:release" },
    { fieldKey: "sys:startDate" }, { fieldKey: "sys:deadline" }, { fieldKey: "cf:1", custom: true },
  ];
  const out = compactDetailFields<F>(fields, () => true, (fieldKey) => ({ fieldKey }), (f) => !!f.custom);
  assert.deepEqual(out.map((f) => f.fieldKey), [
    "sys:customer", "sys:project", "sys:assignee", "sys:manager", "sys:status", "sys:priority", "sys:startDate", "sys:deadline", "cf:1",
  ]);
  for (const key of COMPACT_HIDDEN_FIELD_KEYS) assert.ok(!out.some((f) => f.fieldKey === key), key);
});

test("compactDetailFields: ô không dùng được (không có Dự án / Khách hàng) thì bỏ", () => {
  const out = compactDetailFields([{ fieldKey: "sys:status" }], (k) => k !== "sys:project" && k !== "sys:customer", (fieldKey) => ({ fieldKey }), () => false);
  assert.deepEqual(out.map((f) => f.fieldKey), COMPACT_DETAIL_FIELD_KEYS.filter((k) => k !== "sys:project" && k !== "sys:customer"));
});
