// node:test — chạy: npx tsx --test src/lib/work-week/report-rules.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  autoWorkItemIds,
  canEditReportDate,
  dailyAttachmentKey,
  dailyAttachmentPrefix,
  HIDDEN_BLOCK_TITLE,
  maskAutoSummary,
  parseStoredAttachments,
  parseStoredAuto,
  pastBlockMinutes,
  progressedEntries,
  removedAttachmentUrls,
  reportListPreview,
  reportPreview,
  summarizeBlocks,
  type StoredAutoSummary,
} from "@/lib/work-week/report-rules";

/** Giờ VN → instant. */
const vn = (iso: string) => new Date(`${iso}+07:00`);

test("hạn sửa: hôm nay luôn được; hôm qua trước 12:00; còn lại không", () => {
  const morning = vn("2026-10-23T11:59:00");
  const noon = vn("2026-10-23T12:00:00");
  assert.equal(canEditReportDate("2026-10-23", morning), true);
  assert.equal(canEditReportDate("2026-10-23", vn("2026-10-23T23:59:00")), true);
  assert.equal(canEditReportDate("2026-10-22", morning), true);
  assert.equal(canEditReportDate("2026-10-22", noon), false);
  assert.equal(canEditReportDate("2026-10-21", morning), false);
  assert.equal(canEditReportDate("2026-10-24", morning), false);
  // Đổi ngày theo giờ VN (00:30 VN = 17:30 UTC hôm trước).
  assert.equal(canEditReportDate("2026-10-23", vn("2026-10-24T00:30:00")), true);
});

test("tóm tắt: gộp khoảng trắng, cắt 140 ký tự", () => {
  assert.equal(reportPreview("  a\n\nb   c "), "a b c");
  const long = "x".repeat(200);
  const preview = reportPreview(long);
  assert.equal(preview.length, 140);
  assert.ok(preview.endsWith("…"));
  assert.equal(reportPreview(""), "");
});

test("phút đã qua của khối: chưa tới = 0, đang diễn ra tính tới now", () => {
  const now = vn("2026-10-23T10:30:30");
  assert.equal(pastBlockMinutes(vn("2026-10-23T09:00:00"), vn("2026-10-23T10:00:00"), now), 60);
  assert.equal(pastBlockMinutes(vn("2026-10-23T10:00:00"), vn("2026-10-23T11:00:00"), now), 30);
  assert.equal(pastBlockMinutes(vn("2026-10-23T11:00:00"), vn("2026-10-23T12:00:00"), now), 0);
});

test("tổng hợp khối: theo giờ bắt đầu, bỏ khối chưa diễn ra, cộng phút", () => {
  const now = vn("2026-10-23T15:00:00");
  const out = summarizeBlocks(
    [
      { title: "B", startAt: vn("2026-10-23T13:00:00"), endAt: vn("2026-10-23T14:30:00"), taskKey: "APP-2", workItemId: "w2" },
      { title: "A", startAt: vn("2026-10-23T08:00:00"), endAt: vn("2026-10-23T09:00:00"), taskKey: null, workItemId: null },
      { title: "C", startAt: vn("2026-10-23T16:00:00"), endAt: vn("2026-10-23T17:00:00"), taskKey: "APP-3", workItemId: "w3" },
    ],
    now,
  );
  assert.deepEqual(out.blocks.map((b) => [b.title, b.minutes]), [["A", 60], ["B", 90]]);
  assert.equal(out.totalMinutes, 150);
});

test("việc có tiến độ đổi trong ngày", () => {
  const rows = progressedEntries([
    { key: "A-1", title: "đổi", workItemId: "w1", to: 60, previous: 40, createdThatDay: false },
    { key: "A-2", title: "không đổi", workItemId: "w2", to: 40, previous: 40, createdThatDay: false },
    { key: "A-3", title: "chưa biết đầu ngày", workItemId: "w3", to: 50, previous: null, createdThatDay: false },
    { key: "A-4", title: "tạo hôm nay", workItemId: "w4", to: 20, previous: null, createdThatDay: true },
    { key: "A-5", title: "tạo hôm nay, 0%", workItemId: "w5", to: 0, previous: null, createdThatDay: true },
  ]);
  assert.deepEqual(rows.map((r) => [r.key, r.from, r.to]), [["A-1", 40, 60], ["A-4", 0, 20]]);
});

const STORED: StoredAutoSummary = {
  blocks: [
    { title: "Họp", minutes: 30, taskKey: null, workItemId: null },
    { title: "Làm APP-1", minutes: 60, taskKey: "APP-1", workItemId: "w1" },
    { title: "Việc mật", minutes: 45, taskKey: "SEC-1", workItemId: "w9" },
  ],
  totalMinutes: 135,
  progressed: [
    { key: "APP-1", title: "Làm APP-1", from: 0, to: 50, workItemId: "w1" },
    { key: "SEC-1", title: "Việc mật", from: 10, to: 20, workItemId: "w9" },
  ],
  checklistDone: [{ key: "SEC-2", title: "mục mật", workItemId: "w9" }],
};

test("che mục người xem không thấy: khối → Bận (giữ phút), việc / checklist → bỏ", () => {
  assert.deepEqual(autoWorkItemIds(STORED), ["w1", "w9"]);
  const masked = maskAutoSummary(STORED, new Set(["w1"]));
  assert.deepEqual(masked.blocks, [
    { title: "Họp", minutes: 30, taskKey: null },
    { title: "Làm APP-1", minutes: 60, taskKey: "APP-1" },
    { title: HIDDEN_BLOCK_TITLE, minutes: 45, taskKey: null },
  ]);
  assert.deepEqual(masked.progressed, [{ key: "APP-1", title: "Làm APP-1", from: 0, to: 50 }]);
  assert.deepEqual(masked.checklistDone, []);
  assert.equal(masked.totalMinutes, 135);
  // null = thấy hết, và không lộ id nội bộ.
  const all = maskAutoSummary(STORED, null);
  assert.equal(all.checklistDone.length, 1);
  assert.ok(!("workItemId" in all.blocks[1]));
});

test("đọc Json auto: dữ liệu hỏng → mặc định an toàn", () => {
  assert.deepEqual(parseStoredAuto(null), { blocks: [], totalMinutes: 0, progressed: [], checklistDone: [] });
  const parsed = parseStoredAuto({
    blocks: [{ title: "x", minutes: "9" }, 3],
    totalMinutes: -5,
    progressed: [{ key: "A", title: "t", from: null, to: 30 }, { key: "B", to: "x" }],
  });
  assert.deepEqual(parsed.blocks, [{ title: "x", minutes: 0, taskKey: null, workItemId: null }]);
  assert.equal(parsed.totalMinutes, 0);
  assert.deepEqual(parsed.progressed, [{ key: "A", title: "t", from: null, to: 30, workItemId: null }]);
  assert.deepEqual(parseStoredAuto(STORED), STORED);
});

test("reportListPreview: chữ báo cáo; chỉ có file → 'Đính kèm n tệp'", () => {
  assert.equal(reportListPreview("  Xong\n A ", 2), "Xong A");
  assert.equal(reportListPreview("", 2), "Đính kèm 2 tệp");
  assert.equal(reportListPreview("  ", 0), "");
});

test("dailyAttachmentKey: chỉ nhận URL đúng người + ngày + tên an toàn", () => {
  const base = "https://cdn.example.com";
  assert.equal(dailyAttachmentPrefix(base, "u1", "2026-10-27"), "https://cdn.example.com/daily-reports/u1/2026-10-27/");
  assert.equal(
    dailyAttachmentKey(base, "u1", "2026-10-27", `${base}/daily-reports/u1/2026-10-27/1761550000000-anh.png`),
    "daily-reports/u1/2026-10-27/1761550000000-anh.png",
  );
  // người khác / ngày khác / thư mục khác / tên lạ / đi ngược thư mục / không phải R2
  assert.equal(dailyAttachmentKey(base, "u1", "2026-10-27", `${base}/daily-reports/u2/2026-10-27/1-a.png`), null);
  assert.equal(dailyAttachmentKey(base, "u1", "2026-10-27", `${base}/daily-reports/u1/2026-10-26/1-a.png`), null);
  assert.equal(dailyAttachmentKey(base, "u1", "2026-10-27", `${base}/tasks/u1-1-a.png`), null);
  assert.equal(dailyAttachmentKey(base, "u1", "2026-10-27", `${base}/daily-reports/u1/2026-10-27/a.png`), null);
  assert.equal(dailyAttachmentKey(base, "u1", "2026-10-27", `${base}/daily-reports/u1/2026-10-27/1-../x.png`), null);
  assert.equal(dailyAttachmentKey(base, "u1", "2026-10-27", `${base}/daily-reports/u1/2026-10-27/1-a b.png`), null);
  assert.equal(dailyAttachmentKey(base, "u1", "2026-10-27", "https://evil.com/daily-reports/u1/2026-10-27/1-a.png"), null);
  assert.equal(dailyAttachmentKey("", "u1", "2026-10-27", "/daily-reports/u1/2026-10-27/1-a.png"), null);
});

test("parseStoredAttachments + removedAttachmentUrls", () => {
  assert.deepEqual(parseStoredAttachments(null), []);
  assert.deepEqual(parseStoredAttachments([{ url: "u", name: "n", size: 3, mimeType: "image/png" }, { name: "thiếu url" }, 5]), [
    { url: "u", name: "n", size: 3, mimeType: "image/png" },
  ]);
  assert.deepEqual(parseStoredAttachments([{ url: "u", size: -1 }]), [{ url: "u", name: "file", size: 0, mimeType: "application/octet-stream" }]);
  const a = { url: "a", name: "a", size: 1, mimeType: "x" };
  const b = { url: "b", name: "b", size: 1, mimeType: "x" };
  assert.deepEqual(removedAttachmentUrls([a, b], [b]), ["a"]);
  assert.deepEqual(removedAttachmentUrls([a], [a, b]), []);
  assert.deepEqual(removedAttachmentUrls([], []), []);
});
