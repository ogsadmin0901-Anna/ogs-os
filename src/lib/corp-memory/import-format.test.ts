// node:test — chạy: node --import tsx --test src/lib/corp-memory/import-format.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  formatCheckInFile,
  formatLearningFile,
  formatPlanFile,
  checkInSummary,
  IMPORT_FILE_NAME,
  learningSummary,
  planSummary,
  importKey,
} from "@/lib/corp-memory/import-format";

test("importKey: khoá nạp theo nguồn — nạp lại cùng nguồn trúng đúng file", () => {
  assert.deepEqual(importKey("checkin", "proj1"), { source: "checkin", sourceRef: "proj1" });
  assert.deepEqual(importKey("learning", "proj1"), { source: "learning", sourceRef: "proj1" });
  assert.deepEqual(importKey("plan", "proj1"), { source: "plan", sourceRef: "proj1" });
  assert.equal(IMPORT_FILE_NAME.checkin, "Check-in.md");
  assert.equal(IMPORT_FILE_NAME.learning, "Bài học.md");
  assert.equal(IMPORT_FILE_NAME.plan, "File plan.md");
});

test("formatCheckInFile: mới nhất ở trên, mỗi check-in 1 mục (ngày, người, trạng thái, ghi chú, chỉ tiêu trước → sau)", () => {
  const md = formatCheckInFile("Giải mùa đông", [
    { createdAt: new Date("2026-11-10T03:00:00Z"), authorName: "An", status: "ON_TRACK", note: "Ổn", targets: [] },
    {
      createdAt: new Date("2026-11-17T20:00:00Z"),
      authorName: "Bình",
      status: "AT_RISK",
      note: null,
      targets: [{ name: "Người đăng ký", unit: "người", before: 120, after: 1500.5 }, { name: "Doanh thu", unit: "", before: null, after: 3 }],
    },
  ]);
  assert.match(md, /^# Check-in — Giải mùa đông/);
  const first = md.indexOf("18/11/2026");
  const second = md.indexOf("10/11/2026");
  assert.ok(first > 0 && second > first, "check-in mới nhất (18/11 giờ VN) nằm trên");
  assert.match(md, /## 18\/11\/2026 · Bình · At risk/);
  assert.match(md, /- Người đăng ký: 120 → 1\.500,5 người/);
  assert.match(md, /- Doanh thu: chưa có → 3/);
  assert.match(md, /Ổn/);
  // cùng dữ liệu → cùng nội dung (nạp lại không đổi file)
  assert.equal(md, formatCheckInFile("Giải mùa đông", [
    { createdAt: new Date("2026-11-17T20:00:00Z"), authorName: "Bình", status: "AT_RISK", note: null, targets: [{ name: "Người đăng ký", unit: "người", before: 120, after: 1500.5 }, { name: "Doanh thu", unit: "", before: null, after: 3 }] },
    { createdAt: new Date("2026-11-10T03:00:00Z"), authorName: "An", status: "ON_TRACK", note: "Ổn", targets: [] },
  ]));
});

test("formatCheckInFile: chưa có check-in", () => {
  assert.match(formatCheckInFile("X", []), /Chưa có check-in/);
});

test("formatLearningFile: mỗi bài học 1 mục, mới nhất trên, giữ nội dung; tiêu đề có # không phá cấu trúc", () => {
  const md = formatLearningFile("Giải", [
    { title: "Cũ", body: "nội dung cũ", authorName: "An", createdAt: new Date("2026-11-01T00:00:00Z") },
    { title: "## Mới", body: "# tiêu đề trong bài\nchi tiết", authorName: "Bình", createdAt: new Date("2026-11-15T00:00:00Z") },
  ]);
  assert.match(md, /^# Bài học — Giải/);
  assert.ok(md.indexOf("Mới") < md.indexOf("Cũ"));
  assert.match(md, /## Mới\n_15\/11\/2026 · Bình_/);
  assert.match(md, /### tiêu đề trong bài/, "tiêu đề trong nội dung bị hạ cấp ≥ 3");
  assert.equal(md.split("\n").filter((l) => l.startsWith("## ")).length, 2);
});

test("formatPlanFile: ghi link + lần cập nhật, không chép nội dung; đã xoá file → ghi rõ", () => {
  const md = formatPlanFile("Giải", {
    fileName: "plan.xlsx",
    fileUrl: "https://media.example.com/project/x/plan.xlsx",
    sourceUrl: "https://docs.google.com/spreadsheets/d/abc",
    uploadedAt: new Date("2026-11-18T02:00:00Z"),
    uploaderName: "An",
    sheets: [{ name: "Plan", rows: 40, cols: 8 }],
  });
  assert.match(md, /plan\.xlsx/);
  assert.match(md, /https:\/\/media\.example\.com\/project\/x\/plan\.xlsx/);
  assert.match(md, /docs\.google\.com/);
  assert.match(md, /18\/11\/2026 09:00 · An/);
  assert.match(md, /Plan \(40 dòng × 8 cột\)/);
  assert.match(formatPlanFile("Giải", null), /chưa có file plan/i);
});

test("tóm tắt file tự nạp: nói được file đang có gì (không lấy câu giới thiệu chung)", () => {
  const checkIns = [
    { createdAt: new Date("2026-11-10T03:00:00Z"), authorName: "An", status: "ON_TRACK", note: "Ổn", targets: [] },
    { createdAt: new Date("2026-11-17T03:00:00Z"), authorName: "Bình", status: "AT_RISK", note: "Thiếu người", targets: [] },
  ];
  assert.equal(checkInSummary(checkIns), "2 lần check-in · mới nhất 17/11/2026 · Bình · At risk: Thiếu người");
  assert.equal(checkInSummary([]), "Chưa có check-in");
  assert.equal(
    learningSummary([
      { title: "Cũ", body: null, authorName: "An", createdAt: new Date("2026-11-01T00:00:00Z") },
      { title: "Mới", body: null, authorName: "An", createdAt: new Date("2026-11-02T00:00:00Z") },
    ]),
    "2 bài học · mới nhất: Mới; Cũ",
  );
  assert.equal(planSummary(null), "Dự án chưa có file plan");
  assert.match(planSummary({ fileName: "p.xlsx", fileUrl: "https://x/p.xlsx", sourceUrl: null, uploadedAt: new Date("2026-11-18T02:00:00Z"), uploaderName: null, sheets: [] }), /^p\.xlsx · cập nhật 18\/11\/2026/);
});
