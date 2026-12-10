// Daily Report — hàm THUẦN (không React, không DOM): chọn ngày, nhãn trạng thái / hạn sửa, tóm tắt → gạch đầu dòng,
// gộp chữ báo cáo cũ (3 ô) vào 1 ô, file đính kèm, khoá + đọc / ghi nháp. Có test node:test cạnh bên.

import { addDays, formatDayMonth, VN_OFFSET_MS, type Ymd } from "@/lib/calendar-time";
import type { DailyAttachment, DailyAutoSummary, DailyReport, DailyReportListItem } from "@/lib/work-week/types";
import type { Translate } from "@/i18n/translate";
import type { AppLocale } from "@/i18n/locale";

// ---------- ngày ----------

/** Ngày mặc định khi mở tuần: hôm nay nếu nằm trong tuần, không thì ngày cuối tuần (CN). */
export function defaultReportDay(today: Ymd, weekStart: Ymd): Ymd {
  const weekEnd = addDays(weekStart, 6);
  return today >= weekStart && today <= weekEnd ? today : weekEnd;
}

/** Ngày `day` có thuộc tuần bắt đầu `weekStart` không. */
export function isInWeek(day: Ymd, weekStart: Ymd): boolean {
  return day >= weekStart && day <= addDays(weekStart, 6);
}

// ---------- giờ / phút ----------

/** 0 → "0h" · 45 → "45p" · 120 → "2h" · 150 → "2h30". */
export function formatHours(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return m === 0 ? "0h" : `${m}p`;
  return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, "0")}`;
}

/** Giờ VN "hh:mm" của 1 thời điểm ISO; khác ngày báo cáo → kèm "dd/mm". Chuỗi hỏng → "". */
export function formatSubmittedAt(iso: string | null, reportDate?: Ymd, locale: AppLocale = "vi"): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const vn = new Date(t + VN_OFFSET_MS);
  const hhmm = `${String(vn.getUTCHours()).padStart(2, "0")}:${String(vn.getUTCMinutes()).padStart(2, "0")}`;
  const day = vn.toISOString().slice(0, 10);
  return reportDate && day !== reportDate ? `${hhmm} ${formatDayMonth(day, locale)}` : hhmm;
}

/** Nhãn chip trạng thái: "Đã nộp 17:32" / "Chưa nộp". */
export function statusLabel(tr: Translate, submittedAt: string | null, reportDate: Ymd | undefined, locale: AppLocale): string {
  if (!submittedAt) return tr("chuaNop");
  const time = formatSubmittedAt(submittedAt, reportDate, locale);
  return time ? tr("daNop", { time }) : tr("daNop2");
}

/** Hạn sửa báo cáo của ngày `date`: hết ngày đó hoặc tới 12:00 hôm sau (giờ VN) — "Sửa được tới 12:00 24/10". */
export function editWindowLabel(tr: Translate, date: Ymd, locale: AppLocale): string {
  return tr("suaDuocToi1200", { value: formatDayMonth(addDays(date, 1), locale) });
}

// ---------- tóm tắt tự động → chữ ----------

/** "APP-12 30% → 60%" (chưa có % đầu ngày → "APP-12 → 60%"). */
export function progressLine(p: DailyAutoSummary["progressed"][number]): string {
  const from = p.from === null ? "" : ` ${p.from}%`;
  return `${p.key}${from} → ${p.to}%`;
}

/** Các dòng gạch đầu dòng (không có "- ") từ phần tự tổng hợp — dùng cho nút "Chèn từ tự tổng hợp". */
export function summaryLines(tr: Translate, auto: DailyAutoSummary): string[] {
  const lines: string[] = [];
  for (const p of auto.progressed) lines.push(`${p.key} ${p.title}: ${p.from === null ? "" : `${p.from}% → `}${p.to}%`);
  for (const c of auto.checklistDone) lines.push(`Xong checklist ${c.key} ${c.title}`);
  // Khối thời gian chưa gắn việc / gắn việc chưa nhắc ở trên — tránh lặp.
  const mentioned = new Set([...auto.progressed.map((p) => p.key), ...auto.checklistDone.map((c) => c.key)]);
  for (const b of auto.blocks) {
    if (b.taskKey && mentioned.has(b.taskKey)) continue;
    const label = b.taskKey ? `${b.taskKey} ${b.title}` : b.title;
    lines.push(`${label} (${formatHours(b.minutes)})`);
  }
  if (auto.totalMinutes > 0) lines.push(tr("tongThoiGianLam", { value: formatHours(auto.totalMinutes) }));
  return lines.map((l) => l.trim()).filter((l) => l.length > 0);
}

/** Danh sách "- …" từ phần tự tổng hợp ("" khi không có gì). */
export function summaryToBullets(tr: Translate, auto: DailyAutoSummary): string {
  return summaryLines(tr, auto)
    .map((l) => `- ${l}`)
    .join("\n");
}

/** Nối khối gạch đầu dòng vào cuối ô báo cáo (xuống dòng nếu ô đã có chữ). */
export function appendBullets(existing: string, bullets: string): string {
  if (!bullets) return existing;
  const base = existing.replace(/\s+$/, "");
  return base ? `${base}\n${bullets}` : bullets;
}

/** Phần tự tổng hợp có gì để hiện / chèn không. */
export function hasAutoContent(auto: DailyAutoSummary): boolean {
  return auto.blocks.length + auto.progressed.length + auto.checklistDone.length > 0 || auto.totalMinutes > 0;
}

// ---------- báo cáo cũ (3 ô) → 1 ô ----------

export const LEGACY_TOMORROW_LABEL = (tr: Translate) => (tr("ngayMai"));
export const LEGACY_BLOCKERS_LABEL = (tr: Translate) => (tr("vuongMac"));

/**
 * Chữ cho ô báo cáo khi chính chủ sửa báo cáo CŨ: kết quả + "Ngày mai:\n…" + "Vướng mắc:\n…" (chỉ phần có chữ, cách
 * nhau 1 dòng trống). Báo cáo mới (legacy rỗng) → giữ nguyên.
 */
export function mergeLegacyText(tr: Translate, report: string, legacy: DailyReport["legacy"]): string {
  const tomorrow = legacy.tomorrow.trim();
  const blockers = legacy.blockers.trim();
  if (!tomorrow && !blockers) return report;
  const parts = [report.trim()];
  if (tomorrow) parts.push(`${LEGACY_TOMORROW_LABEL(tr)}:\n${tomorrow}`);
  if (blockers) parts.push(`${LEGACY_BLOCKERS_LABEL(tr)}:\n${blockers}`);
  return parts.filter((p) => p.length > 0).join("\n\n");
}

/** Mục phụ của báo cáo cũ để hiện dưới chữ chính (bỏ mục rỗng). */
export function legacySections(tr: Translate, legacy: DailyReport["legacy"]): { label: string; text: string; warn: boolean }[] {
  const sections = [
    { label: LEGACY_TOMORROW_LABEL(tr), text: legacy.tomorrow.trim(), warn: false },
    { label: LEGACY_BLOCKERS_LABEL(tr), text: legacy.blockers.trim(), warn: true },
  ];
  return sections.filter((s) => s.text.length > 0);
}

// ---------- file đính kèm ----------

const INLINE_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

/** Ảnh hiện thumbnail được (đúng các loại route upload kiểm magic bytes). */
export function isImageAttachment(file: Pick<DailyAttachment, "mimeType">): boolean {
  return INLINE_IMAGE_TYPES.has(file.mimeType);
}

/** Chia file mới chọn theo số chỗ còn lại (`used` = đã gắn + đang tải): nhận phần đầu, đếm phần bị bỏ. */
export function takeWithinLimit<T>(files: readonly T[], used: number, max: number): { accepted: T[]; skipped: number } {
  const room = Math.max(0, max - used);
  return { accepted: files.slice(0, room), skipped: Math.max(0, files.length - room) };
}

// ---------- nháp (localStorage) ----------

export interface DailyDraft {
  report: string;
  attachments: DailyAttachment[];
}

/** Bản nháp ban đầu của editor từ báo cáo đã lưu (báo cáo cũ → gộp 3 ô vào 1). */
export function draftFromReport(tr: Translate, report: Pick<DailyReport, "report" | "legacy" | "attachments">): DailyDraft {
  return { report: mergeLegacyText(tr, report.report, report.legacy), attachments: report.attachments };
}

const DRAFT_PREFIX = "ww-daily-draft:v1";

/** Khoá nháp theo người + ngày. */
export function draftKey(userId: string, date: Ymd): string {
  return `${DRAFT_PREFIX}:${userId}:${date}`;
}

function parseDraftAttachment(value: unknown): DailyAttachment | null {
  if (!value || typeof value !== "object") return null;
  const a = value as Record<string, unknown>;
  if (typeof a.url !== "string" || typeof a.name !== "string" || typeof a.mimeType !== "string") return null;
  if (typeof a.size !== "number" || !Number.isFinite(a.size)) return null;
  return { url: a.url, name: a.name, size: a.size, mimeType: a.mimeType };
}

/**
 * Đọc nháp đã lưu (chuỗi JSON) — sai dạng → null. Nháp cũ thời 3 ô ({ results, tomorrow, blockers }) → gộp vào 1 ô.
 */
export function parseDraft(tr: Translate, raw: string | null): DailyDraft | null {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== "object") return null;
    const o = v as Record<string, unknown>;
    if (typeof o.report === "string" && Array.isArray(o.attachments)) {
      const attachments = o.attachments.map(parseDraftAttachment);
      if (attachments.some((a) => a === null)) return null;
      return { report: o.report, attachments: attachments as DailyAttachment[] };
    }
    if (typeof o.results === "string" && typeof o.tomorrow === "string" && typeof o.blockers === "string") {
      return { report: mergeLegacyText(tr, o.results, { tomorrow: o.tomorrow, blockers: o.blockers }), attachments: [] };
    }
    return null;
  } catch {
    return null;
  }
}

export function sameDraft(a: DailyDraft, b: DailyDraft): boolean {
  return (
    a.report === b.report &&
    a.attachments.length === b.attachments.length &&
    a.attachments.every((file, i) => file.url === b.attachments[i].url)
  );
}

export function isEmptyDraft(d: DailyDraft): boolean {
  return !d.report.trim() && d.attachments.length === 0;
}

// ---------- danh sách mọi người ----------

/** "12/18 đã nộp". */
export function submittedCounter(tr: Translate, items: readonly DailyReportListItem[]): string {
  return tr("daNop3", { length: items.filter((i) => i.submitted).length, length2: items.length });
}

/** Đã nộp trước (sớm → muộn), chưa nộp sau (theo tên). Trả mảng mới. */
export function sortReportList(items: readonly DailyReportListItem[]): DailyReportListItem[] {
  return [...items].sort((a, b) => {
    if (a.submitted !== b.submitted) return a.submitted ? -1 : 1;
    if (a.submitted && a.submittedAt && b.submittedAt && a.submittedAt !== b.submittedAt) {
      return a.submittedAt < b.submittedAt ? -1 : 1;
    }
    return a.user.name.localeCompare(b.user.name, "vi");
  });
}
