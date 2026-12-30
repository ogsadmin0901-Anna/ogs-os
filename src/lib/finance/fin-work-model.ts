// OGS-396 — FIN Studio V4 · tab "Công việc" của trang Tài chính (/finance?tab=tasks), bố cục như tab Công việc của Client Studio V3
// (OGS-360). THUẦN (máy chủ + trình duyệt + test: fin-work-model.test.ts). Lớp DB: fin-work-server.ts. Giao diện:
// src/components/finance/fin-work-tab.tsx. Dùng lại luật kỳ / nhóm / lọc trạng thái của clients-work-model.ts (không đổi Client Studio).
// Luật (spec OGS-396 v1 mục 5 / 7 / 10):
//  - Việc của tab = việc khối FINANCE người xem đọc được (như tab Tasks cũ OGS-201). Kỳ Ngày / Tuần / Tháng như Công việc V3: việc vào kỳ khi
//    có Deadline hoặc Ngày làm trong kỳ (clientWorkPlace). Việc chưa có ngày không vào bảng, không vào số — tab chỉ báo "N việc chưa có ngày".
//  - 4 thẻ (máy chủ đếm trên MỌI việc có ngày trong kỳ — không đếm từ danh sách, không theo bộ lọc): Cần làm = chưa bắt đầu (Cần làm / Đang
//    chờ) · Đang làm = Đang làm + Chờ duyệt · Hoàn thành = Xong · Quá hạn = chưa đóng và quá hạn (giống luật quá hạn của V3, có thể trùng với
//    Cần làm / Đang làm). Cần làm + Đang làm + Hoàn thành = tổng việc trong kỳ.
//  - Weekly progress: Hoàn thành / tổng việc có ngày trong TUẦN chứa ngày mốc (T2 → CN), % làm tròn xuống. Máy chủ đếm, không theo bộ lọc
//    (kể cả Trạng thái — AC2), không tính việc chưa có ngày, bỏ việc Đã hủy.
//  - Bộ lọc ở trình duyệt (chỉ lọc dòng, không đổi số): ô tìm, Trạng thái, Brand, Ưu tiên, PIC + bấm thẻ.
//  - Bảng nhóm theo PIC (groupClientWork "pic"), mỗi việc 1 dòng (không hiện dòng việc con).

import type { Priority, WorkItemStatus } from "@prisma/client";
import { addDays, calendarWeekStart, isYmd, type Ymd } from "@/lib/calendar-time";
import { isClosedStatus } from "@/lib/work-item-status";
import { isOverdueEntry, isPlanView, type PlanRange, type PlanView } from "@/lib/my-work-plan-model";
import {
  clientWorkPlace,
  matchesClientWorkSearch,
  matchesClientWorkStatus,
  type ClientWorkStatusFilter,
  type ClientWorkView,
} from "@/lib/crm/clients-work-model";
import type { WorkWaiting } from "@/lib/work-waiting-model";

// ---------- Thẻ ----------

export const FIN_WORK_CARDS = ["todo", "doing", "done", "overdue"] as const;
export type FinWorkCard = (typeof FIN_WORK_CARDS)[number];
/** Thẻ đang chọn ("all" = không lọc theo thẻ). */
export type FinWorkCardFilter = FinWorkCard | "all";
export const isFinWorkCardFilter = (v: unknown): v is FinWorkCardFilter =>
  v === "all" || (typeof v === "string" && (FIN_WORK_CARDS as readonly string[]).includes(v));

/** Ngăn chính của 1 việc chưa Hủy: Hoàn thành · Đang làm (Đang làm / Chờ duyệt) · còn lại Cần làm. */
export function finWorkBucket(status: WorkItemStatus): Exclude<FinWorkCard, "overdue"> {
  if (status === "DONE") return "done";
  if (status === "IN_PROGRESS" || status === "IN_REVIEW") return "doing";
  return "todo";
}

/** Đủ để xếp kỳ + đếm 1 việc chính. */
export interface FinWorkCountRow {
  status: WorkItemStatus;
  deadline: Ymd | null;
  /** "HH:mm" (giờ VN) của hạn; null = chỉ ngày. */
  deadlineTime?: string | null;
  startDate?: Ymd | null;
  closedAt?: string | null;
}

export const isFinWorkOverdue = (e: Pick<FinWorkCountRow, "status" | "deadline" | "deadlineTime">, now: Date): boolean =>
  !isClosedStatus(e.status) && isOverdueEntry({ status: e.status, deadline: e.deadline, deadlineTime: e.deadlineTime ?? null }, now);

export const matchesFinWorkCard = (e: Pick<FinWorkCountRow, "status" | "deadline" | "deadlineTime">, card: FinWorkCardFilter, now: Date): boolean => {
  if (card === "all") return true;
  if (card === "overdue") return isFinWorkOverdue(e, now);
  return finWorkBucket(e.status) === card;
};

export type FinWorkCounts = Record<FinWorkCard | "total", number>;

const emptyCounts = (): FinWorkCounts => ({ total: 0, todo: 0, doing: 0, done: 0, overdue: 0 });

/** 4 thẻ + tổng: chỉ việc có ngày trong kỳ (việc chưa có ngày không tính). */
export function buildFinWorkCounts(rows: readonly FinWorkCountRow[], range: PlanRange, today: Ymd, now: Date): FinWorkCounts {
  const c = emptyCounts();
  for (const r of rows) {
    if (clientWorkPlace(r, range, today)?.kind !== "dated") continue;
    c.total += 1;
    c[finWorkBucket(r.status)] += 1;
    if (isFinWorkOverdue(r, now)) c.overdue += 1;
  }
  return c;
}

// ---------- Weekly progress ----------

/** Tuần (T2 → CN) chứa ngày mốc. */
export function finWeekRange(anchor: Ymd): PlanRange {
  const start = calendarWeekStart(anchor);
  return { start, end: addDays(start, 6) };
}

export interface FinWeeklyProgress {
  start: Ymd;
  end: Ymd;
  done: number;
  total: number;
  /** done ÷ total, làm tròn xuống; total 0 → 0. */
  percent: number;
}

/** Hoàn thành / tổng việc có ngày trong tuần chứa `anchor` — không theo bộ lọc, không tính việc chưa có ngày. */
export function buildFinWeeklyProgress(rows: readonly FinWorkCountRow[], anchor: Ymd, today: Ymd): FinWeeklyProgress {
  const week = finWeekRange(anchor);
  let done = 0;
  let total = 0;
  for (const r of rows) {
    if (clientWorkPlace(r, week, today)?.kind !== "dated") continue;
    total += 1;
    if (r.status === "DONE") done += 1;
  }
  return { ...week, done, total, percent: total > 0 ? Math.floor((done * 100) / total) : 0 };
}

// ---------- Bộ lọc ở trình duyệt (không đổi số) ----------

export const FIN_ALL = "all";
/** Giá trị "Chưa có nhãn" / "Chưa giao" của ô Brand / PIC. */
export const FIN_NONE_VALUE = "none";

export const FIN_PRIORITIES = ["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const satisfies readonly Priority[];
export type FinPriorityFilter = typeof FIN_ALL | Priority;
export const isFinPriorityFilter = (v: unknown): v is FinPriorityFilter =>
  v === FIN_ALL || (typeof v === "string" && (FIN_PRIORITIES as readonly string[]).includes(v));

export interface FinWorkFilter {
  card: FinWorkCardFilter;
  search: string;
  status: ClientWorkStatusFilter;
  /** Id nhãn · "none" = chưa có nhãn · "all". */
  brand: string;
  priority: FinPriorityFilter;
  /** Id người được giao · "none" = chưa giao · "all". */
  pic: string;
}

export const DEFAULT_FIN_WORK_FILTER: FinWorkFilter = { card: "all", search: "", status: "all", brand: FIN_ALL, priority: FIN_ALL, pic: FIN_ALL };

/** 1 việc của bảng (dòng V3 rút gọn — đủ cho lọc / nhóm / hiển thị). */
export interface FinWorkFilterable extends FinWorkCountRow {
  title: string;
  key: string | null;
  priority: Priority;
  waiting?: WorkWaiting | null;
  brand?: { id: string; name: string } | null;
  assignee: { id: string; name: string } | null;
}

const matchesRef = (ref: { id: string } | null | undefined, value: string): boolean =>
  value === FIN_ALL || (value === FIN_NONE_VALUE ? !ref : ref?.id === value);

export function matchesFinWorkFilter(e: FinWorkFilterable, f: FinWorkFilter, now: Date): boolean {
  return (
    matchesFinWorkCard(e, f.card, now) &&
    matchesClientWorkStatus(e, f.status) &&
    matchesClientWorkSearch(e, f.search) &&
    matchesRef(e.brand ?? null, f.brand) &&
    matchesRef(e.assignee, f.pic) &&
    (f.priority === FIN_ALL || e.priority === f.priority)
  );
}

/** Áp kỳ + bộ lọc: việc có ngày trong kỳ (bảng) và việc chưa có ngày (chỉ để báo số). */
export function viewFinWork<E extends FinWorkFilterable>(entries: readonly E[], f: FinWorkFilter, range: PlanRange, today: Ymd, now: Date): ClientWorkView<E> {
  const out: ClientWorkView<E> = { dated: [], noDate: [] };
  for (const e of entries) {
    if (!matchesFinWorkFilter(e, f, now)) continue;
    const place = clientWorkPlace(e, range, today);
    if (place?.kind === "dated") out.dated.push({ entry: e, day: place.day });
    else if (place?.kind === "noDate") out.noDate.push(e);
  }
  return out;
}

/** Có lọc khác mặc định (hiện nút Xoá bộ lọc khi bảng trống). */
export const isFinWorkFiltered = (f: FinWorkFilter): boolean =>
  f.card !== "all" || f.search.trim() !== "" || f.status !== "all" || f.brand !== FIN_ALL || f.priority !== FIN_ALL || f.pic !== FIN_ALL;

export interface FinWorkOptions {
  brands: { id: string; name: string }[];
  pics: { id: string; name: string }[];
  /** Có việc chưa gắn nhãn / chưa giao → thêm lựa chọn "Chưa có nhãn" / "Chưa giao". */
  noBrand: boolean;
  noPic: boolean;
}

/** Lựa chọn của ô Brand / PIC: các nhãn / người có trong việc đã tải (tên A–Z). */
export function finWorkOptions(entries: readonly Pick<FinWorkFilterable, "brand" | "assignee">[]): FinWorkOptions {
  const brands = new Map<string, string>();
  const pics = new Map<string, string>();
  let noBrand = false;
  let noPic = false;
  for (const e of entries) {
    if (e.brand) brands.set(e.brand.id, e.brand.name);
    else noBrand = true;
    if (e.assignee) pics.set(e.assignee.id, e.assignee.name);
    else noPic = true;
  }
  const sorted = (m: Map<string, string>) =>
    [...m].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "vi", { sensitivity: "base" }));
  return { brands: sorted(brands), pics: sorted(pics), noBrand, noPic };
}

/** Chữ cái đầu của tên (avatar PIC): "Thu Trang" → "TT"; trống → "?". */
export function finInitials(name: string | null | undefined): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts.length > 1 ? parts[parts.length - 2] : parts[0];
  const last = parts[parts.length - 1];
  return (parts.length > 1 ? `${first[0]}${last[0]}` : first.slice(0, 2)).toUpperCase();
}

// ---------- Lựa chọn lưu của người xem ----------

/** Cookie riêng của tab (máy chủ đọc để tải đúng kỳ ngay lượt đầu) — khác cookie Client Studio / Công việc V3. */
export const FIN_WORK_PREFS_COOKIE = "ogs_fin_work";

export interface FinWorkPrefs {
  view: PlanView;
}

/** Mặc định: kỳ Tuần (khớp thanh Weekly progress). */
export const DEFAULT_FIN_WORK_PREFS: FinWorkPrefs = { view: "week" };

export function parseFinWorkPrefs(raw: string | null | undefined): FinWorkPrefs {
  let obj: Record<string, unknown> = {};
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw.startsWith("%7B") || raw.startsWith("%7b") ? decodeURIComponent(raw) : raw);
      if (parsed && typeof parsed === "object") obj = parsed as Record<string, unknown>;
    } catch {
      obj = {};
    }
  }
  return { view: isPlanView(obj.view) ? obj.view : DEFAULT_FIN_WORK_PREFS.view };
}

export const serializeFinWorkPrefs = (p: FinWorkPrefs): string => encodeURIComponent(JSON.stringify(p));

/** Ngày mốc hợp lệ hoặc hôm nay. */
export const cleanFinWorkAnchor = (raw: unknown, today: Ymd): Ymd => (isYmd(raw) ? raw : today);
