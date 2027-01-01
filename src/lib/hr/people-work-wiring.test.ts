import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// OGS-418 — nối dây tab "Công việc" của People (/hr/work): quyền ở MÁY CHỦ (không chỉ ẩn nút), chỉ khối Nhân sự, không bảng việc mới,
// bảng đúng 5 cột không Brand, dùng lại component Công việc V3 + CSS của FIN / Client Studio.

const root = join(__dirname, "..", "..", "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

test("trang: cổng People giữ nguyên, thân tab = PeopleWorkTab, quyền sửa theo vai (bot chỉ xem)", () => {
  const page = read("src/app/(dashboard)/hr/work/page.tsx");
  assert.match(page, /requireHrDirectoryPage\(\)/);
  assert.match(page, /loadPeopleWork\(session,/);
  assert.match(page, /canEdit=\{canEditPeopleWork\(session\.user\.role\)\}/);
  assert.doesNotMatch(page, /ScreenEmpty/);
});

test("AC1 / AC2: máy chủ đọc thẳng work_item khối PEOPLE AND quyền đọc việc — không bảng task mới", () => {
  const server = read("src/lib/hr/people-work-server.ts");
  assert.match(server, /AND: \[readableWorkItemWhere\(session\), peopleWorkAreaWhere\(\)\]/);
  assert.match(server, /db\.workItem\.findMany\(\{\s*where: \{ AND: \[peopleWorkWhere\(session\), periodWhere\(range, today\)\] \}/);
  assert.match(server, /loadWorkEntriesForItemIds\(session, listIds, now\)/);
  assert.doesNotMatch(server, /FINANCE/);
  const schema = read("prisma/schema.prisma");
  assert.doesNotMatch(schema, /model\s+(HrTask|PeopleTask|PeopleWork)\b/);
});

test("AC5: action kiểm cổng People + bot + việc thuộc khối trước khi đổi trạng thái, rồi đi moveKanbanTask (quyền SỬA việc)", () => {
  const action = read("src/actions/people-work.ts");
  assert.match(action, /^"use server";/);
  const load = action.slice(action.indexOf("export async function getPeopleWork"));
  assert.match(load, /await requireHrDirectory\(\)/);
  const move = action.slice(action.indexOf("export async function movePeopleWorkTask"));
  assert.match(move, /await requireHrDirectory\(\)/);
  assert.match(move, /movePeopleWorkTaskFor\(session,/);
  const server = read("src/lib/hr/people-work-server.ts");
  const fn = server.slice(server.indexOf("export async function movePeopleWorkTaskFor"));
  const bot = fn.indexOf("canEditPeopleWork(session.user.role)");
  const scope = fn.indexOf("peopleWorkWhere(session)");
  const save = fn.indexOf("moveKanbanTask(");
  assert.ok(bot > 0 && scope > bot && save > scope, "thứ tự kiểm: bot → khối → lưu");
  assert.match(fn, /kind: "item"/);
  // moveKanbanTask tự kiểm quyền sửa việc; tick đi complete-task (cũng kiểm ở máy chủ).
  const workItems = read("src/actions/work-items.ts");
  assert.match(workItems.slice(workItems.indexOf("export async function moveKanbanTask")), /assertWorkItemAccess\(session, move\.id, "edit"\)/);
});

test("AC3: bảng đúng 5 cột Task | Status | Priority | Deadline | Task code — không Brand; nhóm PIC + Backlog; dùng lại V3", () => {
  const ui = read("src/components/hr/people-work-tab.tsx");
  const heads = [...ui.matchAll(/<th>\{tFin\("col\.(\w+)"\)\}<\/th>/g)].map((m) => m[1]);
  assert.deepEqual(heads, ["task", "status", "priority", "deadline", "code"]);
  assert.doesNotMatch(ui, /col\.brand|e\.brand/);
  assert.match(ui, /className="cswork finwork peoplework"/);
  assert.match(ui, /import "\.\.\/clients\/clients-work\.css";/);
  assert.match(ui, /import "\.\.\/finance\/fin-studio\.css";/);
  for (const part of ["TaskTick", "WorkKanban", "PlanStepper", "PeriodToggle", "MyTaskDrawer", "MyTaskMobileDetail", "QuickCreateDialog", "MiniMonthCalendar"]) {
    assert.match(ui, new RegExp(`<${part}\\b`), part);
  }
  assert.match(ui, /prefill=\{\{ area: "PEOPLE" \}\}/);
  assert.match(ui, /chip source/);
  assert.match(ui, /className=\{late \? "red" : undefined\}/);
  assert.match(ui, /groupPeopleWork\(shown, data\.today, now\)/);
});

test("vi / en có đủ chữ của tab", () => {
  const vi = JSON.parse(read("messages/vi.json"));
  const en = JSON.parse(read("messages/en.json"));
  const keys = Object.keys(vi.components.hr.peopleWork);
  assert.deepEqual(Object.keys(en.components.hr.peopleWork).sort(), [...keys].sort());
  assert.equal(vi.components.hr.peopleWork.backlog, "Backlog – chưa có ngày");
  const ui = read("src/components/hr/people-work-tab.tsx");
  for (const m of ui.matchAll(/\bt\("(\w+)"/g)) assert.ok(keys.includes(m[1]), `thiếu khoá ${m[1]}`);
});
