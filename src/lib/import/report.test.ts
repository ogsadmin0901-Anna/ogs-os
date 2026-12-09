// node:test — chạy: node --import tsx --test src/lib/import/report.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReportXlsx, reportSheets, REPORT_SHEETS, vnDateTime } from "@/lib/import/report";
import { readXlsx } from "@/lib/import/table-reader";
import type { BatchSummary } from "@/lib/import/types";

const summary: BatchSummary = {
  code: "IMP-20261209-001",
  status: "FAILED",
  startedAt: "2026-12-09T03:00:00.000Z",
  finishedAt: "2026-12-09T03:01:00.000Z",
  createdBy: "kt",
  error: "HR: mất kết nối",
  sources: [
    {
      source: "SALES",
      status: "DONE",
      sheets: [{ source: "SALES", sheet: "Deal", read: 3, imported: 1, already: 0, rejected: 1, pending: 1 }],
      money: [{ month: "2026-01", sheet: 30, imported: 10, already: 0, rejected: 10, pending: 10, diff: 0 }],
      rows: [
        { source: "SALES", sheet: "Deal", rowNumber: 3, code: "DEAL-1", name: "A", outcome: "REJECTED", issues: [{ kind: "NONSTANDARD", reason: "lệch" }, { kind: "MISSING_RELATION", reason: "thiếu khách" }] },
        { source: "SALES", sheet: "Deal", rowNumber: 4, code: "DEAL004", name: "B", outcome: "PENDING", issues: [{ kind: "PENDING_REVIEW", reason: "chờ" }] },
      ],
      created: { CUSTOMER: 0, DEAL: 1 },
      error: null,
    },
    { source: "HR", status: "FAILED", sheets: [], money: [], rows: [], created: {}, error: "mất kết nối" },
  ],
};

test("giờ VN", () => {
  assert.equal(vnDateTime("2026-12-09T18:05:00Z"), "10/12/2026 01:05");
  assert.equal(vnDateTime(null), "");
});

test("mỗi mục 1 sheet; 1 dòng nhiều lý do nằm ở đủ các sheet liên quan", () => {
  const s = reportSheets(summary);
  assert.deepEqual([...s.keys()], Object.values(REPORT_SHEETS));
  const overview = s.get(REPORT_SHEETS.overview)!;
  assert.deepEqual(overview[1], ["Trạng thái", "Lỗi"]);
  assert.ok(overview.some((r) => r[0] === "SALES" && r[1] === "Deal" && r[7] === "Khớp"));
  assert.ok(overview.some((r) => r[0] === "HR" && String(r[7]).startsWith("Lỗi — đã huỷ")));
  assert.ok(overview.some((r) => r[0] === "SALES · Deal" && r[1] === 1));
  assert.deepEqual(s.get(REPORT_SHEETS.money)![1], ["2026-01", 30, 10, 0, 10, 10, 0]);
  assert.deepEqual(s.get(REPORT_SHEETS.nonstandard)!.slice(1), [["SALES", "Deal", 3, "DEAL-1", "A", "lệch"]]);
  assert.deepEqual(s.get(REPORT_SHEETS.missing)!.slice(1), [["SALES", "Deal", 3, "DEAL-1", "A", "thiếu khách"]]);
  assert.equal(s.get(REPORT_SHEETS.duplicate)!.length, 1);
  assert.deepEqual(s.get(REPORT_SHEETS.rejected)!.slice(1).map((r) => [r[3], r[5], r[6]]), [
    ["DEAL-1", "Bị loại", "lệch; thiếu khách"],
    ["DEAL004", "Chờ OGS duyệt", "chờ"],
  ]);
  assert.deepEqual(s.get(REPORT_SHEETS.pending)!.slice(1).map((r) => r[3]), ["DEAL004"]);
});

test("file xlsx đọc lại được", () => {
  const book = readXlsx(buildReportXlsx(summary));
  assert.equal(book.get(REPORT_SHEETS.overview)![0][1], "IMP-20261209-001");
  assert.equal(book.get(REPORT_SHEETS.money)![1][1], "30");
});
