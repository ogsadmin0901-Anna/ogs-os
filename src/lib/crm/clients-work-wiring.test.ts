import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// OGS-360 — nối dây Tab 4 "Công việc" (Client Studio V3): quyền ở MÁY CHỦ (không chỉ ẩn nút), số đếm ở máy chủ, khoá CSS mockup trong .cswork,
// Công việc V3 (/calendar) không đổi ngoài phần dùng chung.

const root = join(__dirname, "..", "..", "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

test("trang: thân tab Công việc = ClientsWorkTab; bỏ thanh Danh mục việc / Vận hành thương mại; ?service= mở chip; cookie riêng", () => {
  const page = read("src/app/(dashboard)/spaces/[spaceId]/customers/page.tsx");
  assert.match(page, /<ClientsWorkTab/);
  assert.doesNotMatch(page, /ClientsCatalogTab|ClientsCommerceTab|workView\.|loadClientsWorkTree/);
  assert.match(page, /const workChip = tab === "work" \? parseWorkChip\(sp\.service\) : null;/);
  assert.match(page, /\(await cookies\(\)\)\.get\(CLIENT_WORK_PREFS_COOKIE\)/);
  // Khối việc của vai đi vào hàm nạp (Tài chính chỉ FIN, CEO mọi khối).
  assert.match(page, /areas: viewer\.workAreas,/);
  assert.match(page, /editWork: viewer\.can\.editWork/);
});

test("máy chủ: bảng số đếm trên mọi việc trong phạm vi (không đếm từ danh sách đã cắt); luôn AND quyền xem + khối việc", () => {
  const src = read("src/lib/crm/clients-work-server.ts");
  assert.match(src, /const where: Prisma\.WorkItemWhereInput = \{ AND: \[readableWorkItemWhere\(session\), areaWhere\(opts\.areas\), scope\] \};/);
  const count = src.indexOf("const matrix = buildClientWorkMatrix(facts, range, today);");
  const cut = src.indexOf("const listIds = ordered.slice(0, CLIENT_WORK_LIST_MAX);");
  assert.ok(count > 0 && cut > count, "đếm trước khi cắt danh sách");
  // Khách chỉ trong phạm vi vai.
  assert.match(src, /const ids = customerIds\.filter\(\(id\) => inScope\.has\(id\)\);/);
});

test("AC5: đổi trạng thái từ tab — người chỉ xem (bot) bị chặn TRƯỚC khi ghi, việc phải thuộc khách + khối; API trả 403 / 404", () => {
  const src = read("src/lib/crm/clients-work-server.ts");
  const fn = src.slice(src.indexOf("export async function moveClientWorkTaskFor("));
  const guard = fn.indexOf("if (!viewer.can.editWork) throw new ActionError(CLIENT_WORK_MSG.readOnly);");
  const scope = fn.indexOf("isClientWorkTask(session, ids, viewer.workAreas");
  const write = fn.indexOf("return moveKanbanTask(");
  assert.ok(guard > 0 && scope > guard && write > scope);
  assert.match(read("src/actions/clients-work.ts"), /return moveClientWorkTaskFor\(session,/);
  assert.match(read("src/app/api/v1/clients/[id]/work/status/route.ts"), /export const POST = clientsRoute<\{ id: string \}>/);
  const route = read("src/lib/crm/clients-route.ts");
  assert.match(route, /message === CLIENT_WORK_MSG\.readOnly \|\| message === CLIENT_WORK_MSG\.denied\) return 403;/);
  assert.match(route, /if \(message === CLIENT_WORK_MSG\.notInScope\) return 404;/);
});

test("AC5: giao diện người chỉ xem — không ô tick, không Tạo việc / Áp mẫu, Kanban chỉ xem (Tài chính có đủ từ Anna 29/12)", () => {
  const ui = read("src/components/clients/clients-work-tab.tsx");
  assert.match(ui, /const tick = \(e: MyWorkEntry\) => \(can\.editWork \? <TaskTick/);
  assert.match(ui, /\{can\.createTask && \(\s*<button type="button" className="mini primary"/);
  assert.match(ui, /\{can\.applyTemplate && \(/);
  assert.match(ui, /readOnly=\{!can\.editWork\}/);
  const kanban = read("src/components/my-tasks/work-v3-kanban.tsx");
  assert.match(kanban, /draggable=\{!busy && !readOnly\}/);
  assert.match(kanban, /\{!readOnly && <StatusSelect/);
});

test("AC5: người chỉ xem mở chi tiết việc — drawer / màn điện thoại chỉ xem (khoá trạng thái, hạn, checklist; ẩn nút Hoàn thành)", () => {
  const ui = read("src/components/clients/clients-work-tab.tsx");
  assert.equal(ui.match(/readOnlyReason=\{can\.editWork \? null : t\("chiXem"\)\}/g)?.length, 2);
  const drawer = read("src/components/my-tasks/my-task-drawer.tsx");
  assert.match(drawer, /loadedDetail && readOnlyReason \? \{ \.\.\.loadedDetail, canEdit: false, readOnlyReason \}/);
  assert.match(drawer, /\{!readOnlyReason && \(\s*<CompleteTaskButton/);
  const mobile = read("src/components/my-tasks/my-task-mobile-detail.tsx");
  assert.match(mobile, /const canEdit = !readOnlyReason && detail\?\.canEdit === true;/);
  assert.match(mobile, /sheet === "status" && detail && canEdit/);
});

test("AC2: List / Kanban chỉ hiện việc có ngày (đúng số thẻ); việc chưa có ngày chỉ báo 1 dòng", () => {
  const ui = read("src/components/clients/clients-work-tab.tsx");
  assert.match(ui, /const rowCount = shown\.dated\.length;/);
  assert.match(ui, /buildV3Kanban\(\{ dated: shown\.dated\.map\(\(d\) => d\.entry\), noDate: \[\], card: "all" \}/);
  assert.match(ui, /t\("chuaCoNgay", \{ n: shown\.noDate\.length \}\)/);
});

test("CSS mockup Tab 4: mọi selector trong .cswork; có đủ lớp riêng Tab 4 + @media 600px", () => {
  const css = read("src/components/clients/clients-work.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const selectors = css
    .replace(/@media[^{]+\{/g, "")
    .split("}")
    .map((block) => block.split("{")[0].trim())
    .filter(Boolean)
    .flatMap((sel) => sel.split(",").map((s) => s.trim()));
  assert.ok(selectors.length > 50);
  for (const sel of selectors) assert.ok(sel.startsWith(".cswork"), sel);
  for (const cls of [".P2", ".source", ".grouphead", ".check", ".taskname", ".month", ".day", ".day.today", ".chips", ".chips button.on", ".service-count"]) {
    assert.ok(css.includes(`.cswork ${cls}`), cls);
  }
  assert.match(css, /@media \(max-width: 600px\) \{[\s\S]*\.cswork \.chips \{\s*flex-wrap: nowrap;\s*overflow-x: auto;/);
  assert.match(read("src/components/clients/clients-work-tab.tsx"), /^"use client";\n\nimport "\.\/clients-work\.css";/);
});

test("AC9: Công việc V3 (/calendar) không đổi — MyTasksView không dùng gì của tab; lựa chọn của tab không dùng khoá của /calendar", () => {
  const view = read("src/components/my-tasks/my-tasks-view.tsx");
  assert.doesNotMatch(view, /clients-work|ClientWork/);
  const model = read("src/lib/crm/clients-work-model.ts");
  assert.match(model, /export const CLIENT_WORK_PREFS_COOKIE = "ogs_clients_work";/);
  assert.doesNotMatch(read("src/components/clients/clients-work-tab.tsx"), /V3_PREFS_KEY|MY_PLAN_PREFS_KEY|ogs\.myTasks/);
});

test("AC7: nhãn nguồn tạo đọc gộp cho các việc đang hiện (không gọi loadCreationSource từng việc); List máy tính có nhãn, điện thoại chuyển vào màn chi tiết (OGS-437)", () => {
  const src = read("src/lib/crm/clients-work-server.ts");
  assert.doesNotMatch(src, /loadCreationSource\(/);
  assert.match(src, /\.then\(\(rows\) => creatorOf\(rows, creatorReader\)\)/);
  assert.match(src, /where: \{ id: \{ in: listIds \} \}/);
  assert.match(src, /creator: creators\.get\(e\.id\) \?\? null,/);
  const tab = read("src/components/clients/clients-work-tab.tsx");
  assert.match(tab, /clientWorkCreatorLabel\(c, \(key, values\) => t\(`nguonTao\.\$\{key\}`, values\)\)/);
  assert.equal(tab.match(/<span className="chip source">\{creatorText\(e\.creator\)\}<\/span>/g)?.length, 1);
  assert.match(tab, /const openedCreator = openedEntry\?\.creator \? creatorText\(openedEntry\.creator\) : null;/);
  assert.match(tab, /creator=\{openedCreator\}/);
});
