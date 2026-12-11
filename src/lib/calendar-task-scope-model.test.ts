// node:test — chạy: npx tsx --test src/lib/calendar-task-scope-model.test.ts
// OGS-146: Lịch cá nhân của nhân viên (chỉ làm việc trong Clients — space CRM) phải có việc có hạn: giữ Task / việc chưa có loại của
// space CRM, chỉ bỏ Deal; space Discovery (đã ngừng) vẫn bỏ; space Dự án giữ nguyên (quyền space lọc riêng).
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEAL_TYPE_NAME, calendarTaskScopeWhere } from "./calendar-task-scope-model";

interface Row {
  spaceId: string;
  spaceType: "SCRUM" | "DISCOVERY" | "CRM";
  typeId: string | null;
  typeName: string | null;
}

type Where = Record<string, unknown>;

/** Bộ đọc tối giản đúng các dạng điều kiện calendarTaskScopeWhere sinh ra (AND, OR, not, null, so bằng). */
function matches(row: Row, where: Where): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (key === "OR") return (value as Where[]).some((part) => matches(row, part));
    if (key === "AND") return (value as Where[]).every((part) => matches(row, part));
    if (key === "spaceId") return row.spaceId === value;
    if (key === "typeId") return row.typeId === value;
    if (key === "space") return compare(row.spaceType, (value as { type: unknown }).type);
    if (key === "workItemType") return row.typeName !== null && compare(row.typeName, (value as { name: unknown }).name);
    throw new Error(`điều kiện lạ: ${key}`);
  });
}

function compare(actual: string, condition: unknown): boolean {
  if (typeof condition === "string") return actual === condition;
  const { not } = condition as { not: string };
  return actual !== not;
}

const keep = (row: Row, spaceId?: string | null) => matches(row, { AND: calendarTaskScopeWhere(spaceId) });

const row = (spaceType: Row["spaceType"], typeName: string | null, spaceId = "s1"): Row => ({
  spaceId,
  spaceType,
  typeId: typeName ? `t-${typeName}` : null,
  typeName,
});

test("space CRM (Clients): giữ Task và việc chưa có loại, bỏ Deal", () => {
  assert.equal(keep(row("CRM", "Task")), true);
  assert.equal(keep(row("CRM", "Bug")), true);
  assert.equal(keep(row("CRM", null)), true);
  assert.equal(keep(row("CRM", DEAL_TYPE_NAME)), false);
});

test("space Dự án giữ mọi loại (quyền space lọc ở điều kiện khác); space Discovery đã ngừng bị bỏ", () => {
  assert.equal(keep(row("SCRUM", "Task")), true);
  assert.equal(keep(row("SCRUM", null)), true);
  assert.equal(keep(row("DISCOVERY", "Task")), false);
});

test("lọc 1 space: chỉ việc của space đó", () => {
  assert.equal(keep(row("CRM", "Task", "s1"), "s1"), true);
  assert.equal(keep(row("CRM", "Task", "s2"), "s1"), false);
  assert.equal(keep(row("CRM", "Task", "s2"), null), true);
});

test("mỗi lần gọi trả mảng mới (người gọi gộp vào AND không làm hỏng lần sau)", () => {
  assert.notEqual(calendarTaskScopeWhere(), calendarTaskScopeWhere());
  assert.equal(calendarTaskScopeWhere().length, 2);
  assert.equal(calendarTaskScopeWhere("s1").length, 3);
});
