import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { WORK_TABLE_DEFAULT_COLUMNS, countChangedFilters, workRowStatus, workTableColumnKeys, workTableLayout } from "./work-table-model";

// OGS-437 — bảng 1 dòng / việc dùng chung: khoá bộ 7 cột mặc định của My Work (cả kéo thả + tay nắm), các tab Khách hàng / FIN / People
// chỉ chọn cột Brand.

const root = join(__dirname, "..", "..", "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

test("My Work: mặc định đúng 7 cột ô tick · Tên việc · Brand (Nhãn · Khách) · Status · Ưu tiên · Deadline · Mã task", () => {
  assert.deepEqual(WORK_TABLE_DEFAULT_COLUMNS, { brand: "brandCustomer" });
  assert.deepEqual(workTableColumnKeys(WORK_TABLE_DEFAULT_COLUMNS), ["tick", "ten", "brand", "status", "uuTien", "deadline", "ma"]);
  const l = workTableLayout(WORK_TABLE_DEFAULT_COLUMNS, false, false);
  assert.equal(l.grid, "grid grid-cols-[30px_minmax(190px,1.8fr)_minmax(90px,.8fr)_105px_83px_77px_108px] items-center gap-[9px] max-[900px]:gap-[7px]");
  assert.equal(l.min, "min-w-[760px]");
  assert.equal(l.tick, "sticky left-0 z-[1] -ml-[9px] self-stretch bg-inherit pl-[9px]");
  assert.match(l.name, /^sticky left-\[39px\] /);
  assert.equal(l.sortable, false);
  // Điện thoại không Tự xếp: cùng lưới với máy tính.
  assert.deepEqual(workTableLayout(WORK_TABLE_DEFAULT_COLUMNS, false, true), l);
});

test("My Work · Tự xếp: thêm cột tay nắm đầu dòng (máy tính 24px, điện thoại 32px), ô tick + Tên việc dời phải và vẫn đứng yên", () => {
  assert.deepEqual(workTableColumnKeys(WORK_TABLE_DEFAULT_COLUMNS, true), ["keo", "tick", "ten", "brand", "status", "uuTien", "deadline", "ma"]);
  const desk = workTableLayout(WORK_TABLE_DEFAULT_COLUMNS, true, false);
  assert.equal(desk.grid, "grid grid-cols-[24px_30px_minmax(190px,1.8fr)_minmax(90px,.8fr)_105px_83px_77px_108px] items-center gap-[9px] max-[900px]:gap-[7px]");
  assert.equal(desk.min, "min-w-[793px]");
  assert.match(desk.tick, /^sticky left-\[33px\] /);
  assert.match(desk.name, /^sticky left-\[72px\] /);
  assert.equal(desk.sortable, true);
  const touch = workTableLayout(WORK_TABLE_DEFAULT_COLUMNS, true, true);
  assert.equal(touch.grid, "grid grid-cols-[32px_30px_minmax(190px,1.8fr)_minmax(90px,.8fr)_105px_83px_77px_108px] items-center gap-[9px] max-[900px]:gap-[7px]");
  assert.equal(touch.min, "min-w-[801px]");
  assert.match(touch.tick, /^sticky left-\[41px\] /);
  assert.match(touch.name, /^sticky left-\[80px\] /);
});

test("không Brand (People): bỏ đúng cột Brand, các cột khác giữ thứ tự; bảng hẹp hơn 99px", () => {
  assert.deepEqual(workTableColumnKeys({ brand: null }), ["tick", "ten", "status", "uuTien", "deadline", "ma"]);
  const l = workTableLayout({ brand: null }, false, true);
  assert.equal(l.grid, "grid grid-cols-[30px_minmax(190px,1.8fr)_105px_83px_77px_108px] items-center gap-[9px] max-[900px]:gap-[7px]");
  assert.equal(l.min, "min-w-[661px]");
  // Chỉ tên nhãn (Khách hàng / FIN): cùng lưới 7 cột với My Work.
  assert.deepEqual(workTableLayout({ brand: "brand" }, false, true), workTableLayout(WORK_TABLE_DEFAULT_COLUMNS, false, true));
});

test("ô Status: My Work hiện đúng trạng thái; 3 tab (waitingAsBlocked) hiện việc cha có cờ chờ là Đang chờ như bảng máy tính / ô lọc", () => {
  const waiting = { userId: null, name: "Khách", what: "Duyệt", followUpDate: null };
  const item = { kind: "item" as const, status: "IN_PROGRESS" as const, waiting };
  // My Work (mặc định tắt): không đổi.
  assert.equal(workRowStatus(item, false), "IN_PROGRESS");
  // Tab: có cờ chờ → BLOCKED ("Đang chờ", màu BLOCKED của My Work).
  assert.equal(workRowStatus(item, true), "BLOCKED");
  assert.equal(workRowStatus({ ...item, status: "TODO" }, true), "BLOCKED");
  // Đã xong / không cờ chờ / việc con: giữ trạng thái (như statusChip của tab).
  assert.equal(workRowStatus({ ...item, status: "DONE" }, true), "DONE");
  assert.equal(workRowStatus({ ...item, waiting: null }, true), "IN_PROGRESS");
  assert.equal(workRowStatus({ ...item, kind: "subtask" as const }, true), "IN_PROGRESS");
});

test("số trên nút Bộ lọc = số ô lọc khác mặc định", () => {
  assert.equal(countChangedFilters([]), 0);
  assert.equal(countChangedFilters([["all", "all"], ["__all__", "__all__"]]), 0);
  assert.equal(countChangedFilters([["TODO", "all"], ["__all__", "__all__"], ["P0", "__all__"]]), 2);
});

test("My Work giữ nguyên: WorkTable vẽ bằng bảng dùng chung với cấu hình mặc định, vẫn truyền Tự xếp (kéo thả + tay nắm)", () => {
  const src = read("src/components/my-tasks/work-v3.tsx");
  const table = src.slice(src.indexOf("export function WorkTable("));
  const call = table.slice(table.indexOf("<WorkRowsTable"), table.indexOf("/>", table.indexOf("<WorkRowsTable")));
  assert.match(call, /sort=\{sort\}/);
  assert.match(call, /touch=\{touch\}/);
  // Không đổi cột / ô tick / bấm dòng / đầu khối của My Work.
  assert.doesNotMatch(call, /columns=|tick=|rowOpens=|waitingAsBlocked|overdueOf=|fitHead/);
  assert.match(table, /head: block\.kind === "all" \? null : headOf\(block\)/);
  assert.match(table, /t\("soViecKhoiXong", \{ shown: block\.rows\.length, done: block\.shownDone \}\)/);
  assert.match(src, /<SortHandle handle=\{sort\.handle\}/);
  assert.match(src, /fitHead \? "max-\[900px\]:w-\[100cqw\]" : "max-\[900px\]:w-\[calc\(100vw-2\.5rem\)\]"/);
  const view = read("src/components/my-tasks/my-tasks-view.tsx");
  assert.match(view, /<WorkTable\s[\s\S]*?touch=\{isMobile\}\s+sort=\{tableSort\}/);
});

test("3 tab Công việc (điện thoại): bảng dùng chung + nút Bộ lọc; máy tính giữ <table> cũ; People không cột Brand", () => {
  const tabs = {
    clients: read("src/components/clients/clients-work-tab.tsx"),
    fin: read("src/components/finance/fin-work-tab.tsx"),
    people: read("src/components/hr/people-work-tab.tsx"),
  };
  for (const [name, ui] of Object.entries(tabs)) {
    assert.match(ui, /<WorkRowsTable\b/, name);
    assert.match(ui, /<WorkTabMobileBar\b/, name);
    assert.match(ui, /<div className="max-\[900px\]:hidden">\s*<div className="filters">/, name);
    assert.match(ui, /<table aria-label=/, name);
    assert.doesNotMatch(ui, /className="mobilecard|className="mobilecards"/, name);
    assert.match(ui, /creator=\{/, name);
    // Việc có cờ chờ ghi "Đang chờ" như bảng máy tính, thẻ số và ô lọc của tab.
    assert.match(ui, /\n\s+waitingAsBlocked\n/, name);
  }
  // People: đầu nhóm Backlog trên điện thoại giữ dòng gợi ý như máy tính.
  assert.match(tabs.people, /hint: t\("backlogGoiY"\)/);
  assert.match(tabs.clients, /columns=\{\{ brand: "brand" \}\}/);
  assert.match(tabs.fin, /columns=\{\{ brand: "brand" \}\}/);
  assert.match(tabs.people, /columns=\{\{ brand: null \}\}/);
  // Khách hàng: chỉ bấm tên mới mở; FIN / People: bấm cả dòng.
  assert.doesNotMatch(tabs.clients, /rowOpens/);
  assert.match(tabs.fin, /rowOpens\b/);
  assert.match(tabs.people, /rowOpens\b/);
  // Việc con nằm ngay dưới việc cha (Khách hàng).
  assert.match(tabs.clients, /\.\.\.e\.subtasks\.map\(\(s\) => \(\{ entry: s, nested: true \}\)\)/);
});

test("hàng công cụ điện thoại của 3 tab: ô tìm + nút Bộ lọc của My Work + dải lọc (Đặt lại · Xong); ẩn ở máy tính", () => {
  const bar = read("src/components/my-tasks/work-tab-mobile.tsx");
  assert.match(bar, /className="min-\[901px\]:hidden"/);
  assert.match(bar, /<WorkSearch\b/);
  assert.match(bar, /<WorkFilterToggle open=\{filtersOpen\} count=\{filterCount\}/);
  assert.match(bar, /<WorkFilterBlock id=\{filtersId\}/);
});

test("màn chi tiết điện thoại có dòng Nguồn tạo (chỉ khi màn cha truyền — My Work không đổi)", () => {
  const src = read("src/components/my-tasks/my-task-mobile-detail.tsx");
  assert.match(src, /\{creator !== undefined && <Field label=\{t\("nguonTao"\)\}>/);
  assert.doesNotMatch(read("src/components/my-tasks/my-tasks-view.tsx"), /creator=\{/);
});
