// Bộ nhớ công ty — dựng nội dung file tự nạp (THUẦN, có test import-format.test.ts): Check-in.md / Bài học.md / File plan.md của dự án.
// Mỗi lần nạp dựng lại TOÀN BỘ file từ dữ liệu gốc (cùng dữ liệu → cùng chữ → không ghi lại),
// khoá nạp (source, sourceRef) để nạp lại trúng đúng file. Ghi DB: src/lib/corp-memory/import.ts.

import { GOAL_STATUS_META } from "@/lib/goal-status";
import { vnYmd } from "@/lib/calendar-time";
import { formatVnDateTime } from "@/lib/corp-memory/vn-format";
import { MEMORY_LIMITS, truncateText, type MemorySource } from "@/lib/corp-memory/model";
import type { GoalStatus } from "@prisma/client";

export type ImportSource = Extract<MemorySource, "checkin" | "learning" | "plan">;

/** Khoá nạp: Check-in / Bài học / File plan theo id dự án. */
export function importKey(source: ImportSource, ref: string): { source: ImportSource; sourceRef: string } {
  return { source, sourceRef: ref };
}

export const IMPORT_FILE_NAME = {
  checkin: "Check-in.md",
  learning: "Bài học.md",
  plan: "File plan.md",
} as const;

/** "18/11/2026" giờ VN. */
export function vnDateLabel(date: Date): string {
  const ymd = vnYmd(date);
  return `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;
}

const NUMBER = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 });
const num = (n: number | null): string => (n === null ? "chưa có" : NUMBER.format(n));

/** 1 dòng chữ người nhập → 1 dòng (không làm vỡ tiêu đề / danh sách). */
const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/** Nội dung nhiều dòng đặt dưới 1 mục "##": hạ mọi tiêu đề # / ## xuống ### để không tách nhầm mục. */
export function demoteHeadings(markdown: string): string {
  let inFence = false;
  return markdown
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
      if (inFence) return line;
      return line.replace(/^\s{0,3}#{1,2}(\s)/, "###$1");
    })
    .join("\n")
    .trim();
}

// ---------- Check-in ----------

export interface CheckInEntry {
  createdAt: Date;
  authorName: string;
  status: string;
  note: string | null;
  targets: { name: string; unit: string | null; before: number | null; after: number }[];
}

const statusLabel = (status: string): string => GOAL_STATUS_META[status as GoalStatus]?.label ?? status;

export function formatCheckInFile(projectName: string, checkIns: readonly CheckInEntry[]): string {
  const head = [`# Check-in — ${oneLine(projectName)}`, "", "Tự nạp từ tab Check-in của dự án — mỗi lần check-in 1 mục, mới nhất ở trên.", ""];
  if (checkIns.length === 0) return [...head, "_Chưa có check-in._", ""].join("\n");
  const sorted = [...checkIns].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const body = sorted.flatMap((c) => [
    `## ${vnDateLabel(c.createdAt)} · ${oneLine(c.authorName)} · ${statusLabel(c.status)}`,
    ...(c.note ? [oneLine(c.note)] : []),
    ...c.targets.map((t) => `- ${oneLine(t.name)}: ${num(t.before)} → ${num(t.after)}${t.unit ? ` ${oneLine(t.unit)}` : ""}`),
    "",
  ]);
  return [...head, ...body].join("\n");
}

// ---------- Bài học ----------

export interface LearningEntry {
  title: string;
  body: string | null;
  authorName: string;
  createdAt: Date;
}

export function formatLearningFile(projectName: string, notes: readonly LearningEntry[]): string {
  const head = [`# Bài học — ${oneLine(projectName)}`, "", "Tự nạp từ tab Learnings của dự án — mới nhất ở trên.", ""];
  if (notes.length === 0) return [...head, "_Chưa có bài học._", ""].join("\n");
  const sorted = [...notes].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const body = sorted.flatMap((n) => [
    `## ${oneLine(n.title).replace(/^#+\s*/, "")}`,
    `_${vnDateLabel(n.createdAt)} · ${oneLine(n.authorName)}_`,
    "",
    ...(n.body?.trim() ? [demoteHeadings(n.body), ""] : []),
  ]);
  return [...head, ...body].join("\n");
}

// ---------- File plan ----------

export interface PlanFileEntry {
  fileName: string;
  fileUrl: string;
  sourceUrl: string | null;
  uploadedAt: Date;
  uploaderName: string | null;
  sheets: { name: string; rows: number; cols: number }[];
}

/** Chỉ ghi link + lần cập nhật (không chép nội dung file — agent đọc nội dung qua API File plan của dự án). */
export function formatPlanFile(projectName: string, plan: PlanFileEntry | null): string {
  const head = [`# File plan — ${oneLine(projectName)}`, ""];
  if (!plan) return [...head, "Dự án hiện chưa có file plan (đã xoá hoặc chưa tải lên).", ""].join("\n");
  return [
    ...head,
    `- Tên file: ${oneLine(plan.fileName)}`,
    `- Link file: ${plan.fileUrl}`,
    ...(plan.sourceUrl ? [`- Lấy từ Google Sheets: ${plan.sourceUrl}`] : []),
    `- Cập nhật: ${formatVnDateTime(plan.uploadedAt)}${plan.uploaderName ? ` · ${oneLine(plan.uploaderName)}` : ""}`,
    ...(plan.sheets.length > 0 ? [`- Các sheet: ${plan.sheets.map((s) => `${oneLine(s.name)} (${s.rows} dòng × ${s.cols} cột)`).join(", ")}`] : []),
    "",
    "Nội dung file xem ở tab File plan của dự án.",
    "",
  ].join("\n");
}

// ---------- Tóm tắt (cột summary — hiện ở danh sách file + mục lục agent) ----------

const cap = (text: string): string => truncateText(text.replace(/\s+/g, " ").trim(), MEMORY_LIMITS.summary);

export function checkInSummary(checkIns: readonly CheckInEntry[]): string {
  if (checkIns.length === 0) return "Chưa có check-in";
  const latest = [...checkIns].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  const head = `${checkIns.length} lần check-in · mới nhất ${vnDateLabel(latest.createdAt)} · ${oneLine(latest.authorName)} · ${statusLabel(latest.status)}`;
  return cap(latest.note ? `${head}: ${latest.note}` : head);
}

export function learningSummary(notes: readonly LearningEntry[]): string {
  if (notes.length === 0) return "Chưa có bài học";
  const titles = [...notes].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 3).map((n) => oneLine(n.title));
  return cap(`${notes.length} bài học · mới nhất: ${titles.join("; ")}`);
}

export function planSummary(plan: PlanFileEntry | null): string {
  if (!plan) return "Dự án chưa có file plan";
  return cap(`${oneLine(plan.fileName)} · cập nhật ${formatVnDateTime(plan.uploadedAt)}${plan.sourceUrl ? " · từ Google Sheets" : ""}`);
}
