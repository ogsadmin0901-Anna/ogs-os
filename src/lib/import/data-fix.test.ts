import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDataFix, previewDataFix, rollbackDataFix } from "./data-fix";
import { MemoryDataFixStore, memoryInvoices } from "./data-fix-memory";
import { AUDIT_APPLY, AUDIT_ROLLBACK, DATA_FIX_KIND, GUIDE_SHEET, PREVIEW_ONLY_SHEET, REVIEW_SHEET, parseReviewTable, type ReviewRow } from "./data-fix-model";
import { DATA_FIX_CONVERSIONS, conversionByKey } from "./data-fix-conversions";

const NOW = new Date("2026-12-20T03:00:00Z");
const APPROVED = new Date("2026-12-20T02:00:00Z");

/** Xem trước → Anna đổi INV-2026-002 sang Đặt cọc, INV-2026-003 sang Thu hộ → dòng đã duyệt. */
async function reviewed(store: MemoryDataFixStore): Promise<ReviewRow[]> {
  const p = await previewDataFix(store, DATA_FIX_CONVERSIONS, { at: NOW, db: "mem" });
  const table = p.sheets.get(REVIEW_SHEET)!.map((r) => [...r]);
  for (const r of table) {
    if (r[2] === "INV-2026-002") r[5] = "Đặt cọc";
    if (r[2] === "INV-2026-003") r[5] = "COLLECTION_3388";
  }
  const parsed = parseReviewTable(table);
  assert.deepEqual(parsed.errors, []);
  return parsed.rows;
}

const input = (rows: readonly ReviewRow[]) => ({ rows, approvedBy: "Anna", approvedAt: APPROVED, runBy: "vận hành", fileName: "duyet.xlsx", fileHash: "f".repeat(64), now: NOW });

test("AC3: xem trước không ghi gì vào DB và cho đủ dòng cũ → mới", async () => {
  const store = new MemoryDataFixStore(memoryInvoices());
  const before = structuredClone(store.data);
  const p = await previewDataFix(store, DATA_FIX_CONVERSIONS, { at: NOW, db: "mem" });
  assert.deepEqual(store.data, before);
  assert.equal(store.writeTransactions, 0);
  assert.equal(p.rows.length, 4);
  assert.ok(p.rows.every((r) => r.oldValue === "REVENUE" && r.newValue === "REVENUE"));
  assert.equal(p.sheets.get(REVIEW_SHEET)!.length, 5);
});

test("xem trước: cột chưa có trong DB (US chưa phát hành) → bỏ qua, ghi lý do", async () => {
  const store = new MemoryDataFixStore({ tables: { fin_invoice: [{ id: "x", code: "INV-1", note: null }] }, batches: [], records: [], audit: [] });
  const p = await previewDataFix(store, DATA_FIX_CONVERSIONS, { at: NOW, db: "mem" });
  assert.equal(p.rows.length, 0);
  assert.match(p.conversions[0].skipped ?? "", /chưa có cột fin_invoice.revenue_type/);
});

test("AC5: áp thành công — đúng nội dung file trong 1 lô, số dòng không giảm, audit_log có người duyệt + giờ duyệt, hoàn tác theo lô", async () => {
  const store = new MemoryDataFixStore(memoryInvoices());
  const rows = await reviewed(store);
  const r = await applyDataFix(store, input(rows));
  assert.ok(r.ok, !r.ok ? r.error : "");
  const types = () => Object.fromEntries(store.data.tables.fin_invoice.map((x) => [x.code, x.revenue_type]));
  assert.deepEqual(types(), { "INV-2026-001": "REVENUE", "INV-2026-002": "DEPOSIT", "INV-2026-003": "COLLECTION_3388", "INV-2026-004": "REVENUE" });
  assert.equal(r.summary.changes.length, 2);
  assert.equal(r.summary.unchanged, 2);
  assert.deepEqual(r.summary.tableCounts, [{ table: "fin_invoice", before: 4, after: 4 }]);
  assert.equal(r.batch.code, "IMP-20261220-001");

  const batch = store.data.batches[0];
  assert.equal(batch.kind, DATA_FIX_KIND);
  assert.equal(batch.status, "DONE");
  assert.equal(store.data.records.length, 2);
  assert.ok(store.data.records.every((x) => x.batchId === batch.id && x.sourceKey.endsWith(`@${batch.code}`)));
  assert.equal(store.data.audit.length, 1);
  const a = store.data.audit[0];
  assert.equal(a.action, AUDIT_APPLY);
  assert.equal(a.entityId, batch.id);
  assert.deepEqual(
    (({ approvedBy, approvedAt, batchCode, rows: n }) => ({ approvedBy, approvedAt, batchCode, n }))(a.after as Record<string, unknown>),
    { approvedBy: "Anna", approvedAt: APPROVED.toISOString(), batchCode: "IMP-20261220-001", n: 2 },
  );

  // Hoàn tác theo lô → về giá trị cũ, lô ROLLED_BACK, audit_log thêm 1 dòng.
  const back = await rollbackDataFix(store, { code: r.batch.code, approvedBy: "Anna", runBy: "vận hành", now: NOW });
  assert.deepEqual(back, { ok: true, code: "IMP-20261220-001", restored: 2, alreadyGone: 0 });
  assert.ok(Object.values(types()).every((v) => v === "REVENUE"));
  assert.equal(store.data.batches[0].status, "ROLLED_BACK");
  assert.ok(store.data.records.every((x) => x.rolledBackAt));
  assert.equal(store.data.audit[1].action, AUDIT_ROLLBACK);
  assert.equal(store.data.tables.fin_invoice.length, 4);
  // Hoàn tác lần 2 → báo đã hoàn tác.
  const again = await rollbackDataFix(store, { code: r.batch.code, approvedBy: "Anna", runBy: "x", now: NOW });
  assert.equal(again.ok, false);

  // Sau hoàn tác: áp lại cùng file được (liên kết cũ đã hết hiệu lực).
  const r2 = await applyDataFix(store, input(rows));
  assert.ok(r2.ok);
  assert.equal(r2.batch.code, "IMP-20261220-002");
});

test("AC4: giá trị cũ không còn khớp DB → báo dòng lệch, không ghi dòng nào (kể cả dòng khớp), không tạo lô / audit", async () => {
  const store = new MemoryDataFixStore(memoryInvoices());
  const rows = await reviewed(store);
  // Sau khi xuất file, có người sửa tay INV-2026-004 trên OS, và xoá INV-2026-001.
  store.data.tables.fin_invoice[3].revenue_type = "DEPOSIT";
  store.data.tables.fin_invoice.splice(0, 1);
  const before = structuredClone(store.data);
  const r = await applyDataFix(store, input(rows));
  assert.equal(r.ok, false);
  if (r.ok) return;
  assert.match(r.error, /2 dòng có giá trị cũ không còn khớp DB — dừng cả lô/);
  assert.deepEqual(
    r.mismatches.map((m) => [m.code, m.reason]),
    [
      ["INV-2026-001", "Không còn trong DB"],
      ["INV-2026-004", 'Giá trị cũ không khớp: file "REVENUE", DB "DEPOSIT"'],
    ],
  );
  assert.deepEqual(store.data, before);
});

test("hoàn tác bị chặn khi ô đã bị sửa tiếp sau khi áp — không đổi gì", async () => {
  const store = new MemoryDataFixStore(memoryInvoices());
  const r = await applyDataFix(store, input(await reviewed(store)));
  assert.ok(r.ok);
  store.data.tables.fin_invoice[1].revenue_type = "REVENUE"; // Finance sửa tay INV-2026-002 sau khi áp
  const before = structuredClone(store.data);
  const back = await rollbackDataFix(store, { code: r.batch.code, approvedBy: "Anna", runBy: "x", now: NOW });
  assert.equal(back.ok, false);
  if (back.ok) return;
  assert.match(back.error, /1 ô đã bị sửa sau khi áp — không đổi gì/);
  assert.deepEqual(store.data, before);
  const missing = await rollbackDataFix(store, { code: "IMP-KHONG-CO", approvedBy: "A", runBy: "x" });
  assert.deepEqual(missing, { ok: false, error: "Không có lô IMP-KHONG-CO", mismatches: [] });
});

test("AC3 (OGS-180): mục chỉ xem trước → sheet riêng cũ → mới, không ghi DB, không lẫn vào sheet áp; file SQL đã chạy → 0 dòng", async () => {
  const data = memoryInvoices();
  data.previewOnly = {
    "ogs180-notification-category": [
      { id: "n1", code: null, old: "system", new: "chat", note: "Loại mention" },
      { id: "n2", code: null, old: "system", new: "assign", note: "Loại task_assigned" },
    ],
    "ogs180-notification-read-at": [{ id: "n1", code: null, old: null, new: "2026-12-01 09:00:00", note: "=SUM(A1)" }],
  };
  const store = new MemoryDataFixStore(data);
  const before = structuredClone(store.data);
  const p = await previewDataFix(store, DATA_FIX_CONVERSIONS, { at: NOW, db: "mem" });
  assert.deepEqual(store.data, before);
  assert.equal(store.writeTransactions, 0);
  assert.equal(p.rows.length, 4); // sheet "Đối chiếu" chỉ có hoá đơn
  assert.equal(p.previewOnlyRows.length, 3);
  const po = p.sheets.get(PREVIEW_ONLY_SHEET)!;
  assert.deepEqual(po[1], ["notification", "n1", "", "category", "system", "chat", "Loại mention"]);
  assert.deepEqual(po[3], ["notification", "n1", "", "read_at", "", "2026-12-01 09:00:00", "'=SUM(A1)"]);
  // DB chưa có cột (memory không có bảng notification) → dùng câu "trước db push", ghi rõ ở Hướng dẫn.
  const cat = p.conversions.find((c) => c.conv.key === "ogs180-notification-category")!;
  assert.deepEqual([cat.rows, cat.skipped, cat.beforePush], [2, null, true]);
  const guide = p.sheets.get(GUIDE_SHEET)!.map((r) => r.join(" | ")).join("\n");
  assert.match(guide, /Chỉ xem trước — file prisma\/sql\/2026-12-19-ogs180-notifications.sql tự chạy khi phát hành/);
  assert.match(guide, /Anna đồng ý thì phát hành; không đồng ý thì hoãn phát hành/);

  // Áp file đã duyệt: sheet "Đối chiếu" không có dòng OGS-180 → chỉ áp hoá đơn.
  const parsed = parseReviewTable(p.sheets.get(REVIEW_SHEET));
  assert.deepEqual(parsed.errors, []);
  assert.ok(parsed.rows.every((r) => r.table === "fin_invoice"));

  // File SQL đã chạy rồi → câu đề xuất không còn dòng nào.
  const after = new MemoryDataFixStore({ ...memoryInvoices(), previewOnly: {} });
  const p2 = await previewDataFix(after, [conversionByKey("ogs180-notification-category")!], { at: NOW, db: "mem" });
  assert.equal(p2.previewOnlyRows.length, 0);
  assert.equal(p2.sheets.get(PREVIEW_ONLY_SHEET)!.length, 1);
  // Chỉ chọn hoá đơn → không có sheet "Chỉ xem trước".
  const p3 = await previewDataFix(store, [conversionByKey("invoice-revenue-type")!], { at: NOW, db: "mem" });
  assert.equal(p3.sheets.has(PREVIEW_ONLY_SHEET), false);
});
