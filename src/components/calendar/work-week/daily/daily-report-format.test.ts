// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/components/calendar/work-week/daily/daily-report-format.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DailyAttachment, DailyAutoSummary, DailyReportListItem } from "@/lib/work-week/types";
import {
  appendBullets,
  defaultReportDay,
  draftFromReport,
  draftKey,
  editWindowLabel,
  formatHours,
  formatSubmittedAt,
  hasAutoContent,
  isEmptyDraft,
  isImageAttachment,
  isInWeek,
  legacySections,
  mergeLegacyText,
  parseDraft,
  progressLine,
  sameDraft,
  sortReportList,
  statusLabel,
  submittedCounter,
  summaryLines,
  summaryToBullets,
  takeWithinLimit,
} from "./daily-report-format";
import { testTranslator } from "@/i18n/test-translator";
const tDailyReportFormat = testTranslator("components.calendar.workWeek.daily.dailyReportFormat");

const EMPTY: DailyAutoSummary = { blocks: [], totalMinutes: 0, progressed: [], checklistDone: [] };

test("defaultReportDay: hôm nay trong tuần → hôm nay; ngoài tuần → CN của tuần", () => {
  assert.equal(defaultReportDay("2026-10-23", "2026-10-19"), "2026-10-23");
  assert.equal(defaultReportDay("2026-10-19", "2026-10-19"), "2026-10-19");
  assert.equal(defaultReportDay("2026-10-25", "2026-10-19"), "2026-10-25");
  assert.equal(defaultReportDay("2026-10-23", "2026-10-12"), "2026-10-18");
  assert.equal(defaultReportDay("2026-10-23", "2026-10-26"), "2026-11-01");
});

test("isInWeek", () => {
  assert.equal(isInWeek("2026-10-19", "2026-10-19"), true);
  assert.equal(isInWeek("2026-10-25", "2026-10-19"), true);
  assert.equal(isInWeek("2026-10-26", "2026-10-19"), false);
  assert.equal(isInWeek("2026-10-18", "2026-10-19"), false);
});

test("formatHours", () => {
  assert.equal(formatHours(0), "0h");
  assert.equal(formatHours(45), "45p");
  assert.equal(formatHours(120), "2h");
  assert.equal(formatHours(150), "2h30");
  assert.equal(formatHours(65), "1h05");
  assert.equal(formatHours(-10), "0h");
});

test("formatSubmittedAt / statusLabel: giờ VN, khác ngày báo cáo kèm ngày", () => {
  // 10:32 UTC = 17:32 VN cùng ngày
  assert.equal(formatSubmittedAt("2026-10-23T10:32:00.000Z", "2026-10-23"), "17:32");
  // 18:00 UTC 23/10 = 01:00 VN 24/10 → nộp hôm sau
  assert.equal(formatSubmittedAt("2026-10-23T18:00:00.000Z", "2026-10-23"), "01:00 24/10");
  assert.equal(formatSubmittedAt(null), "");
  assert.equal(formatSubmittedAt("hỏng"), "");
  assert.equal(statusLabel(tDailyReportFormat, null, undefined, "vi"), "Chưa nộp");
  assert.equal(statusLabel(tDailyReportFormat, "2026-10-23T10:32:00.000Z", "2026-10-23", "vi"), "Đã nộp 17:32");
  assert.equal(statusLabel(tDailyReportFormat, "x", undefined, "vi"), "Đã nộp");
});

test("editWindowLabel: tới 12:00 hôm sau, qua tháng", () => {
  assert.equal(editWindowLabel(tDailyReportFormat, "2026-10-23", "vi"), "Sửa được tới 12:00 24/10");
  assert.equal(editWindowLabel(tDailyReportFormat, "2026-10-31", "vi"), "Sửa được tới 12:00 1/11");
});

test("progressLine", () => {
  assert.equal(progressLine({ key: "APP-12", title: "x", from: 30, to: 60 }), "APP-12 30% → 60%");
  assert.equal(progressLine({ key: "APP-12", title: "x", from: null, to: 60 }), "APP-12 → 60%");
});

test("summaryToBullets: tiến độ, checklist, khối chưa nhắc, tổng giờ — không lặp việc đã nhắc", () => {
  const auto: DailyAutoSummary = {
    blocks: [
      { title: "Làm API", minutes: 90, taskKey: "APP-12" },
      { title: "Họp team", minutes: 30, taskKey: null },
      { title: "Fix bug", minutes: 60, taskKey: "APP-15" },
    ],
    totalMinutes: 180,
    progressed: [{ key: "APP-12", title: "Làm API", from: 30, to: 60 }],
    checklistDone: [{ key: "APP-13", title: "Viết test" }],
  };
  assert.deepEqual(summaryLines(tDailyReportFormat, auto), [
    "APP-12 Làm API: 30% → 60%",
    "Xong checklist APP-13 Viết test",
    "Họp team (30p)",
    "APP-15 Fix bug (1h)",
    "Tổng thời gian làm: 3h",
  ]);
  assert.equal(summaryToBullets(tDailyReportFormat, auto).split("\n")[0], "- APP-12 Làm API: 30% → 60%");
  assert.equal(summaryToBullets(tDailyReportFormat, EMPTY), "");
});

test("summaryLines: % đầu ngày null → chỉ % cuối", () => {
  const auto = { ...EMPTY, progressed: [{ key: "A-1", title: "T", from: null, to: 40 }] };
  assert.deepEqual(summaryLines(tDailyReportFormat, auto), ["A-1 T: 40%"]);
});

test("appendBullets", () => {
  assert.equal(appendBullets("", "- a"), "- a");
  assert.equal(appendBullets("Xong việc X\n\n", "- a"), "Xong việc X\n- a");
  assert.equal(appendBullets("giữ nguyên", ""), "giữ nguyên");
});

test("hasAutoContent", () => {
  assert.equal(hasAutoContent(EMPTY), false);
  assert.equal(hasAutoContent({ ...EMPTY, totalMinutes: 15 }), true);
  assert.equal(hasAutoContent({ ...EMPTY, checklistDone: [{ key: "A-1", title: "T" }] }), true);
});

const PNG: DailyAttachment = { url: "https://cdn.x/daily-reports/u1/2026-10-27/1-a.png", name: "a.png", size: 10, mimeType: "image/png" };
const PDF: DailyAttachment = { url: "https://cdn.x/daily-reports/u1/2026-10-27/2-b.pdf", name: "b.pdf", size: 20, mimeType: "application/pdf" };

test("mergeLegacyText: gộp Ngày mai / Vướng mắc (chỉ phần có chữ) vào 1 ô", () => {
  assert.equal(mergeLegacyText(tDailyReportFormat, "Xong A", { tomorrow: "", blockers: "" }), "Xong A");
  assert.equal(mergeLegacyText(tDailyReportFormat, "Xong A", { tomorrow: "Làm B", blockers: "" }), "Xong A\n\nNgày mai:\nLàm B");
  assert.equal(mergeLegacyText(tDailyReportFormat, "Xong A", { tomorrow: "", blockers: " Cần C \n" }), "Xong A\n\nVướng mắc:\nCần C");
  assert.equal(
    mergeLegacyText(tDailyReportFormat, "Xong A\n", { tomorrow: "Làm B", blockers: "Cần C" }),
    "Xong A\n\nNgày mai:\nLàm B\n\nVướng mắc:\nCần C",
  );
  assert.equal(mergeLegacyText(tDailyReportFormat, "", { tomorrow: "Làm B", blockers: "" }), "Ngày mai:\nLàm B");
  assert.equal(mergeLegacyText(tDailyReportFormat, "giữ  nguyên ", { tomorrow: "  ", blockers: "\n" }), "giữ  nguyên ");
});

test("legacySections: chỉ mục có chữ, Vướng mắc được đánh dấu", () => {
  assert.deepEqual(legacySections(tDailyReportFormat, { tomorrow: "", blockers: "" }), []);
  assert.deepEqual(legacySections(tDailyReportFormat, { tomorrow: " Làm B ", blockers: "Cần C" }), [
    { label: "Ngày mai", text: "Làm B", warn: false },
    { label: "Vướng mắc", text: "Cần C", warn: true },
  ]);
});

test("draftFromReport: báo cáo cũ gộp chữ, giữ file", () => {
  assert.deepEqual(draftFromReport(tDailyReportFormat, { report: "A", legacy: { tomorrow: "B", blockers: "" }, attachments: [PNG] }), {
    report: "A\n\nNgày mai:\nB",
    attachments: [PNG],
  });
});

test("isImageAttachment + takeWithinLimit", () => {
  assert.equal(isImageAttachment(PNG), true);
  assert.equal(isImageAttachment(PDF), false);
  assert.equal(isImageAttachment({ mimeType: "image/svg+xml" }), false);
  assert.deepEqual(takeWithinLimit(["a", "b", "c"], 8, 10), { accepted: ["a", "b"], skipped: 1 });
  assert.deepEqual(takeWithinLimit(["a"], 10, 10), { accepted: [], skipped: 1 });
  assert.deepEqual(takeWithinLimit(["a"], 12, 10), { accepted: [], skipped: 1 });
  assert.deepEqual(takeWithinLimit(["a", "b"], 0, 10), { accepted: ["a", "b"], skipped: 0 });
});

test("nháp: khoá theo người + ngày, đọc an toàn, nháp cũ 3 ô được gộp", () => {
  assert.equal(draftKey("u1", "2026-10-23"), "ww-daily-draft:v1:u1:2026-10-23");
  assert.notEqual(draftKey("u1", "2026-10-23"), draftKey("u2", "2026-10-23"));
  assert.deepEqual(parseDraft(tDailyReportFormat, JSON.stringify({ report: "a", attachments: [PNG] })), { report: "a", attachments: [PNG] });
  // nháp cũ (trước khi gộp 1 ô)
  assert.deepEqual(parseDraft(tDailyReportFormat, JSON.stringify({ results: "a", tomorrow: "b", blockers: "" })), {
    report: "a\n\nNgày mai:\nb",
    attachments: [],
  });
  assert.equal(parseDraft(tDailyReportFormat, null), null);
  assert.equal(parseDraft(tDailyReportFormat, "{hỏng"), null);
  assert.equal(parseDraft(tDailyReportFormat, JSON.stringify({ results: 1, tomorrow: "", blockers: "" })), null);
  assert.equal(parseDraft(tDailyReportFormat, JSON.stringify({ report: "a", attachments: [{ url: "x" }] })), null);
  assert.equal(parseDraft(tDailyReportFormat, JSON.stringify({ report: "a" })), null);
  assert.equal(parseDraft(tDailyReportFormat, "null"), null);
  assert.equal(sameDraft({ report: "a", attachments: [PNG] }, { report: "a", attachments: [PNG] }), true);
  assert.equal(sameDraft({ report: "a", attachments: [] }, { report: "a ", attachments: [] }), false);
  assert.equal(sameDraft({ report: "a", attachments: [PNG] }, { report: "a", attachments: [] }), false);
  assert.equal(sameDraft({ report: "a", attachments: [PNG, PDF] }, { report: "a", attachments: [PDF, PNG] }), false);
  assert.equal(isEmptyDraft({ report: "  \n", attachments: [] }), true);
  assert.equal(isEmptyDraft({ report: "", attachments: [PNG] }), false);
});

const row = (name: string, submittedAt: string | null): DailyReportListItem => ({
  user: { id: name, name, avatarUrl: null },
  submitted: submittedAt !== null,
  submittedAt,
  preview: "",
  totalMinutes: 0,
  attachmentCount: 0,
});

test("submittedCounter + sortReportList (không đổi mảng gốc)", () => {
  const items = [row("Bình", null), row("An", "2026-10-23T11:00:00.000Z"), row("Chi", "2026-10-23T09:00:00.000Z"), row("Ánh", null)];
  assert.equal(submittedCounter(tDailyReportFormat, items), "2/4 đã nộp");
  assert.equal(submittedCounter(tDailyReportFormat, []), "0/0 đã nộp");
  const sorted = sortReportList(items);
  assert.deepEqual(sorted.map((r) => r.user.name), ["Chi", "An", "Ánh", "Bình"]);
  assert.equal(items[0].user.name, "Bình");
});
