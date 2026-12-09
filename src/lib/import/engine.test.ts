// node:test — chạy: npx tsx --test src/lib/import/engine.test.ts
// Chạy thử / chạy lại / hoàn tác công cụ import (OGS-70) trên bộ dữ liệu giả (fixtures/) với DB giả trong bộ nhớ.
import { test } from "node:test";
import assert from "node:assert/strict";
import { runImport, rollbackBatch, type RunOptions } from "@/lib/import/engine";
import { reportSheets, REPORT_SHEETS } from "@/lib/import/report";
import { CRM_SPACE_ID, fakeStore, fixtureFiles } from "@/lib/import/test-fixtures";
import type { MemoryImportStore } from "@/lib/import/memory-store";
import type { BatchSummary, SheetStats } from "@/lib/import/types";

const NOW = new Date("2026-12-09T03:00:00Z");

async function run(store: MemoryImportStore, extra: Partial<RunOptions> = {}) {
  const reports: BatchSummary[] = [];
  const result = await runImport(store, {
    sources: ["SALES", "HR"],
    files: fixtureFiles(),
    createdBy: "Kỹ thuật viên",
    now: () => NOW,
    writeReport: async (s) => { reports.push(structuredClone(s)); },
    ...extra,
  });
  assert.ok(result.ok, result.ok ? "" : result.errors.join("; "));
  return { ...result, report: reports[0] };
}

const stats = (s: BatchSummary) => new Map(s.sources.flatMap((x) => x.sheets).map((x) => [`${x.source}/${x.sheet}`, x]));
const counts = (st: SheetStats | undefined) => st && [st.read, st.imported, st.already, st.rejected, st.pending];
const rowsOf = (s: BatchSummary, sheet: string) => reportSheets(s).get(sheet)!.slice(1);
const codesIn = (s: BatchSummary, sheet: string) => new Set(rowsOf(s, sheet).map((r) => String(r[3])));

test("AC1: chạy bộ giả — số dòng nhập + loại + chờ duyệt = số dòng đọc; tổng tiền theo tháng khớp", async () => {
  const store = fakeStore();
  const { summary, report } = await run(store);
  assert.equal(summary.status, "DONE");
  assert.match(summary.code, /^IMP-20261209-001$/);
  const st = stats(summary);
  //                                       [đọc, nhập, đã có, loại, chờ]
  assert.deepEqual(counts(st.get("SALES/Khách hàng")), [17, 6, 0, 11, 0]);
  assert.deepEqual(counts(st.get("SALES/Deal")), [17, 6, 0, 9, 2]);
  assert.deepEqual(counts(st.get("HR/Nhân sự")), [13, 6, 0, 7, 0]);
  for (const s of st.values()) assert.equal(s.imported + s.already + s.rejected + s.pending, s.read, `${s.source}/${s.sheet}`);

  const money = summary.sources.find((s) => s.source === "SALES")!.money;
  assert.deepEqual(money.map((m) => [m.month, m.sheet, m.imported, m.rejected, m.pending, m.diff]), [
    ["2026-01", 80_000_000, 80_000_000, 0, 0, 0],
    ["2026-02", 40_000_000, 32_000_000, 0, 8_000_000, 0],
    ["2026-03", 67_000_000, 25_000_000, 42_000_000, 0, 0],
    ["2026-04", 14_500_000, 6_000_000, 4_000_000, 4_500_000, 0],
  ]);
  // Báo cáo đã xuất trước khi chốt lô; lô lưu summary.
  assert.equal(report.code, summary.code);
  const batch = await store.findBatch(summary.code);
  assert.equal(batch?.status, "DONE");
  assert.equal(batch?.summary?.code, summary.code);
  assert.equal(store.data.customers.size, 1 + 6);
  assert.equal(store.data.deals.size, 1 + 6);
  assert.equal(store.data.employees.size, 1 + 6);
  assert.equal(store.data.contracts.size, 6);
  assert.equal(store.data.records.length, 6 + 6 + 6 * 2);
  // Mã Sheet giữ làm mã chính thức; deal gắn đúng khách; Cancel có lý do mất.
  const deal = (code: string) => [...store.data.deals.values()].find((d) => d.dealCode === code)!;
  const cus = (code: string) => [...store.data.customers.values()].find((c) => c.code === code)!;
  assert.equal(deal("DEAL001").customerId, cus("CUS001").id);
  assert.equal(deal("DEAL016").customerId, cus("CUS002").id);
  assert.equal(deal("DEAL016").ownerId, "u-minh");
  assert.equal(deal("DEAL005").lossReason, "Khách chọn bên khác");
  assert.equal(deal("DEAL002").leadDate, "2026-01-15");
  assert.equal(cus("CUS004").ownerId, "u-lan");
  assert.equal(cus("CUS001").phone, "0901111001");
});

test("AC2: chạy lại cùng file — không tạo bản ghi mới, dòng đã nhập ghi 'đã có từ lô trước'", async () => {
  const store = fakeStore();
  await run(store);
  const before = { c: store.data.customers.size, d: store.data.deals.size, e: store.data.employees.size, k: store.data.contracts.size, r: store.data.records.length };
  const { summary } = await run(store);
  assert.equal(summary.code, "IMP-20261209-002");
  assert.deepEqual({ c: store.data.customers.size, d: store.data.deals.size, e: store.data.employees.size, k: store.data.contracts.size, r: store.data.records.length }, before);
  const st = stats(summary);
  assert.deepEqual(counts(st.get("SALES/Khách hàng")), [17, 0, 6, 11, 0]);
  assert.deepEqual(counts(st.get("SALES/Deal")), [17, 0, 6, 9, 2]);
  assert.deepEqual(counts(st.get("HR/Nhân sự")), [13, 0, 6, 7, 0]);
  for (const s of summary.sources) assert.deepEqual(Object.values(s.created).filter((n) => n > 0), []);
  const money = summary.sources.find((s) => s.source === "SALES")!.money;
  assert.ok(money.every((m) => m.imported === 0 && m.diff === 0));
  assert.equal(money[0].already, 80_000_000);
});

test("AC3: hoàn tác lô chưa ai sửa — xoá hết bản ghi của lô, lô 'Đã hoàn tác', import lại nhập lại được", async () => {
  const store = fakeStore();
  const { summary } = await run(store);
  const r = await rollbackBatch(store, summary.code, new Date("2026-12-09T04:00:00Z"));
  assert.ok(r.ok);
  assert.deepEqual(r.deleted, { EMPLOYEE_CONTRACT: 6, DEAL: 6, EMPLOYEE: 6, CUSTOMER: 6 });
  // DB về đúng như trước lô (chỉ còn bản ghi có sẵn).
  assert.deepEqual([...store.data.customers.keys()], ["cus-old"]);
  assert.deepEqual([...store.data.deals.keys()], ["deal-old"]);
  assert.deepEqual([...store.data.employees.keys()], ["emp-old"]);
  assert.equal(store.data.contracts.size, 0);
  assert.ok(store.data.records.every((x) => x.rolledBackAt));
  const batch = await store.findBatch(summary.code);
  assert.equal(batch?.status, "ROLLED_BACK");
  assert.ok(batch?.rolledBackAt);
  // Hoàn tác lần 2 → báo đã hoàn tác.
  const again = await rollbackBatch(store, summary.code);
  assert.equal(again.ok, false);
  // Import lại → nhập lại đủ.
  const { summary: s2 } = await run(store);
  assert.deepEqual(counts(stats(s2).get("SALES/Khách hàng")), [17, 6, 0, 11, 0]);
  assert.deepEqual(counts(stats(s2).get("HR/Nhân sự")), [13, 6, 0, 7, 0]);
  assert.equal(store.data.deals.size, 7);
});

test("AC4: 1 bản ghi của lô bị sửa sau import → hoàn tác không xoá gì, in bản ghi đó", async () => {
  const store = fakeStore();
  const { summary } = await run(store);
  const cus = [...store.data.customers.values()].find((c) => c.code === "CUS003")!;
  cus.phone = "0999999999"; // người dùng sửa SĐT trên OS
  const sizes = () => [store.data.customers.size, store.data.deals.size, store.data.employees.size, store.data.contracts.size];
  const before = sizes();
  const r = await rollbackBatch(store, summary.code);
  assert.equal(r.ok, false);
  assert.ok(!r.ok);
  assert.equal(r.blockers.length, 1);
  assert.equal(r.blockers[0].sourceKey, "CUS003");
  assert.equal(r.blockers[0].entityType, "CUSTOMER");
  assert.match(r.blockers[0].reason, /sửa/);
  assert.deepEqual(sizes(), before);
  assert.equal((await store.findBatch(summary.code))?.status, "DONE");
  assert.ok(store.data.records.every((x) => !x.rolledBackAt));
});

test("Hoàn tác bị chặn khi dữ liệu ngoài lô trỏ tới bản ghi của lô (deal mới gắn khách, bình luận vào nhân sự)", async () => {
  const store = fakeStore();
  const { summary } = await run(store);
  const cus = [...store.data.customers.values()].find((c) => c.code === "CUS005")!;
  store.data.deals.set("deal-new", { id: "deal-new", spaceId: CRM_SPACE_ID, dealCode: "DEAL017", customerId: cus.id, title: "Deal tạo tay sau import" });
  const emp = [...store.data.employees.values()].find((e) => e.code === "NV002")!;
  store.data.refs.push({ table: "comment", rowId: "cmt-1", targetType: "EMPLOYEE", targetId: emp.id });
  const r = await rollbackBatch(store, summary.code);
  assert.ok(!r.ok);
  assert.deepEqual(r.blockers.map((b) => b.sourceKey).sort(), ["CUS005", "NV002"]);
  assert.ok(r.blockers.every((b) => /ngoài lô/.test(b.reason)));
  assert.equal(store.data.customers.size, 1 + 6 + 0);
  assert.equal(store.data.deals.size, 1 + 6 + 1);
});

test("AC5: Leave → Nghỉ việc, Freelancer + Internship → Thực tập, phòng ban tên cũ → BOD / FIN / Commercial Operation", async () => {
  const store = fakeStore();
  await run(store);
  const emp = (code: string) => [...store.data.employees.values()].find((e) => e.code === code)!;
  const contractOf = (code: string) => [...store.data.contracts.values()].find((c) => c.employeeId === emp(code).id)!;
  assert.equal(emp("NV001").departmentId, "dep-bod");
  assert.equal(emp("NV002").departmentId, "dep-fin");
  assert.equal(emp("NV003").departmentId, "dep-co");
  assert.equal(emp("NV004").departmentId, "dep-co");
  assert.equal(emp("NV002").status, "RESIGNED");
  assert.equal(emp("NV011").status, "RESIGNED");
  assert.equal(emp("NV001").status, "ACTIVE");
  assert.equal(emp("NV005").status, "PROBATION");
  assert.equal(contractOf("NV003").type, "INTERN");
  assert.equal(contractOf("NV011").type, "INTERN");
  assert.equal(contractOf("NV004").type, "COLLABORATOR"); // Freelancer không phải Internship
  assert.equal(contractOf("NV001").type, "OFFICIAL");
  assert.equal(contractOf("NV005").type, "PROBATION");
  assert.equal(contractOf("NV004").startDate, "2025-05-01"); // không có ngày HĐ → ngày vào làm
  assert.equal(contractOf("NV002").endDate, "2025-06-30");
  assert.equal(emp("NV002").jobTitleId, "jt-acc");
  assert.equal(emp("NV001").jobTitleId, null);
});

test("AC6: mã trùng / lệch chuẩn / quan hệ thiếu / Pending-Cancel không được nhập và nằm đúng sheet báo cáo kèm lý do", async () => {
  const store = fakeStore();
  const { summary } = await run(store);
  const importedCodes = new Set([
    ...[...store.data.customers.values()].map((c) => c.code),
    ...[...store.data.deals.values()].map((d) => d.dealCode),
    ...[...store.data.employees.values()].map((e) => e.code),
  ]);
  const dup = codesIn(summary, REPORT_SHEETS.duplicate);
  for (const c of ["CUS007", "CUS009", "CUS011", "CUS012", "CUS013", "DEAL011", "DEAL020", "NV008", "NV009", "NV010"]) assert.ok(dup.has(c), `trùng: ${c}`);
  const nonstd = codesIn(summary, REPORT_SHEETS.nonstandard);
  assert.deepEqual([...nonstd].sort(), ["CUS-006", "DEAL-09", "KH000123", "nv-007"]);
  const missing = codesIn(summary, REPORT_SHEETS.missing);
  assert.deepEqual([...missing].sort(), ["CUS014", "DEAL007", "DEAL008", "NV006"]);
  const pending = rowsOf(summary, REPORT_SHEETS.pending);
  assert.deepEqual(pending.map((r) => r[3]), ["DEAL004", "DEAL014"]);
  assert.ok(pending.every((r) => /chờ OGS duyệt/i.test(String(r[5]))));
  // Khách của dòng Pending/ Cancel vẫn được nhập; deal đó thì không (không mặc định Lost).
  assert.ok(importedCodes.has("CUS001"));
  assert.ok(!importedCodes.has("DEAL004"));
  for (const c of ["CUS-006", "KH000123", "CUS011", "CUS014", "DEAL007", "DEAL008", "DEAL-09", "DEAL011", "NV006", "nv-007", "NV008", "NV010", "NV012"]) {
    assert.ok(!importedCodes.has(c), `không được nhập: ${c}`);
  }
  // "Dòng không nhập": mọi dòng bị loại + chờ duyệt, có nguồn / sheet / số dòng / mã / lý do.
  const rejected = rowsOf(summary, REPORT_SHEETS.rejected);
  assert.equal(rejected.length, 11 + 9 + 2 + 7);
  assert.ok(rejected.every((r) => r[0] && r[1] && Number(r[2]) >= 2 && String(r[6]).length > 0));
  const reason = (code: string) => String(rejected.find((r) => r[3] === code)?.[6]);
  assert.match(reason("DEAL008"), /CUS007 không nhập được/);
  assert.match(reason("DEAL007"), /không có trong file lẫn trong OS/);
  assert.match(reason("NV006"), /Phòng R&D.*chưa có trong OS/);
  assert.match(reason("DEAL006"), /lý do mất/);
  assert.match(reason("DEAL015"), /không khớp Pipeline Stage/);
  assert.match(reason("CUS011"), /CUS009 – Bida Có Sẵn/);
  // Dòng trống trong file không tính.
  assert.ok(!rejected.some((r) => r[2] === 17 && r[1] === "Khách hàng"));
});

test("AC7: mã lớn nhất đã nhập CUS150 → khách tạo mới sau import nhận CUS151; hoàn tác không kéo lùi bộ đếm", async () => {
  const store = fakeStore();
  const { summary } = await run(store);
  assert.equal(store.data.counters.get(`${CRM_SPACE_ID}:CUS`), 150);
  assert.equal(store.data.counters.get(`${CRM_SPACE_ID}:DEAL`), 20); // DEAL016 < DEAL020 có sẵn → giữ 20
  const r = await rollbackBatch(store, summary.code);
  assert.ok(r.ok);
  assert.equal(store.data.counters.get(`${CRM_SPACE_ID}:CUS`), 150);
  assert.equal(store.nextCustomerCode(CRM_SPACE_ID), "CUS151");
});

test("Thiếu cột bắt buộc → dừng trước khi tạo lô, không ghi gì", async () => {
  const store = fakeStore();
  const files = fixtureFiles();
  const deal = files.get("SALES")!.get("Deal")!;
  files.get("SALES")!.set("Deal", deal.map((row) => row.slice(0, 3))); // bỏ cột Giá trị, Ngày nhận lead, Trạng thái…
  const result = await runImport(store, { sources: ["SALES", "HR"], files, createdBy: "x", now: () => NOW, writeReport: async () => {} });
  assert.equal(result.ok, false);
  assert.ok(!result.ok);
  assert.match(result.errors.join("\n"), /SALES \/ Deal: thiếu cột bắt buộc "Giá trị \(VND\)", "Ngày nhận lead", "Trạng thái"/);
  assert.equal(store.batches.length, 0);
  assert.equal(store.data.customers.size, 1);
  assert.equal(store.data.records.length, 0);
});

test("Thiếu file / space CRM không rõ → dừng, không tạo lô", async () => {
  const store = fakeStore();
  const noHr = await runImport(store, { sources: ["HR"], files: new Map(), createdBy: "x", writeReport: async () => {} });
  assert.ok(!noHr.ok && /HR: không thấy file HR\.xlsx/.test(noHr.errors[0]));
  const badSpace = await runImport(store, { sources: ["SALES"], files: fixtureFiles(["SALES"]), crmSpace: "KHONGCO", createdBy: "x", writeReport: async () => {} });
  assert.ok(!badSpace.ok && /không có space CRM "KHONGCO"/.test(badSpace.errors[0]));
  assert.equal(store.batches.length, 0);
});

test("Lỗi giữa chừng → huỷ phần đã ghi của nguồn đang chạy, lô sang 'Lỗi'; nguồn trước giữ nguyên và hoàn tác được", async () => {
  const store = fakeStore({ failOn: { entityType: "EMPLOYEE", after: 3 } });
  const reports: BatchSummary[] = [];
  const result = await runImport(store, { sources: ["SALES", "HR"], files: fixtureFiles(), createdBy: "x", now: () => NOW, writeReport: async (s) => { reports.push(s); } });
  assert.ok(result.ok);
  assert.equal(result.summary.status, "FAILED");
  assert.match(result.summary.error ?? "", /^HR: Lỗi giả lập/);
  assert.equal((await store.findBatch(result.summary.code))?.status, "FAILED");
  assert.equal(reports.length, 1); // vẫn có báo cáo để xem
  // HR: không còn gì (kể cả 3 nhân sự đã ghi trước lỗi); SALES: đã ghi xong trước đó.
  assert.equal(store.data.employees.size, 1);
  assert.equal(store.data.contracts.size, 0);
  assert.ok(store.data.records.every((r) => r.source === "SALES"));
  assert.equal(store.data.customers.size, 7);
  const rb = await rollbackBatch(store, result.summary.code);
  assert.ok(rb.ok);
  assert.equal(store.data.customers.size, 1);
});

test("Lô đang chạy / không có → không hoàn tác", async () => {
  const store = fakeStore();
  assert.match((await rollbackBatch(store, "IMP-20260101-001")).ok ? "" : "Không có lô", /Không có lô/);
  const b = await store.createBatch({ sources: ["HR"], createdBy: "x", now: NOW });
  const r = await rollbackBatch(store, b.code);
  assert.ok(!r.ok && /đang chạy/.test(r.error));
});
