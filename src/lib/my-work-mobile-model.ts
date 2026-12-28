import { isClosedStatus } from "@/lib/work-item-status";
import { vnYmd, type Ymd } from "@/lib/calendar-time";
import type { MyWorkEntry } from "@/lib/my-work-types";
import { matchesPlanFacets, type PlanFilters } from "@/lib/my-work-plan-model";
import { matchesSearch, normalizeSearch } from "@/lib/my-work-space-model";
import { waitingGroupOf } from "@/lib/work-waiting-model";

// OGS-278 — "Việc của tôi" trên điện thoại (≤ 900px, /calendar?view=tasks). THUẦN (test: my-work-mobile-model.test.ts). Luật (spec mục 6):
//  - Hàng chip (mỗi lần 1 chip): Hôm nay · Trễ hạn · Chờ tôi duyệt (CEO / Quản trị / Manager) · Tất cả (mặc định) · AI cần tôi (CEO / Admin).
//    Hôm nay = hạn hôm nay (giờ VN) + việc đang chờ tới ngày follow-up (OGS-311) · Trễ hạn = hạn trước hôm nay, chưa xong · Tất cả = mọi việc đã tải khớp bộ lọc.
//    Chờ tôi duyệt / AI cần tôi = danh sách riêng (nút Chờ tôi duyệt OGS-179 / tab AI OGS-151) — không tính ở đây.
//    OGS-323: chip Chờ tôi duyệt dùng CÙNG nguồn với nút máy tính (GET /api/v1/approvals/mine — có dòng Duyệt mã) → cùng số, cùng dòng; chip
//    hiện theo approvalsEntryVisible (approval-model.ts): CEO / Quản trị / Manager, hoặc người có ít nhất 1 dòng (truyền vào `canApprove`).
//  - Trạng thái trong bảng Lọc (1 lựa chọn): Chưa xong (mặc định — ẩn Xong / Huỷ / Lưu trữ) · Hoàn thành · Đã huỷ · Đã lưu trữ. Việc người
//    xem đã lưu trữ CHỈ ở "Đã lưu trữ" (như OGS-270).
//  - Số trên chip = số việc khớp bộ lọc của bảng Lọc (ưu tiên · Không gian · dự án · trạng thái) + ô tìm, theo luật của từng chip.
//  - Thứ tự: trễ hạn → hôm nay → sắp tới (hạn gần trước) → không hạn; cùng ngày: có giờ trước (giờ sớm trước), rồi ưu tiên cao trước.

/** Ngưỡng "điện thoại" của danh sách việc 1 dòng — Việc của tôi (OGS-278) và Lịch > Việc (OGS-280) dùng chung. */
export const MY_WORK_MOBILE_QUERY = "(max-width: 900px)";

//  - OGS-310: chip "Focus" (sau Tất cả) = chế độ Daily Focus (luật nhóm: my-work-focus-model.ts — không tính ở đây); số trên chip = số việc mở
//    của người xem. Chọn chip này = chọn chế độ "focus" của màn (nhớ trên URL + trình duyệt như máy tính).
export type MobileChip = "today" | "overdue" | "approvals" | "all" | "focus" | "ai";
export const DEFAULT_MOBILE_CHIP: MobileChip = "all";

export type MobileStatus = "open" | "done" | "cancelled" | "archived";
export const MOBILE_STATUSES: readonly MobileStatus[] = ["open", "done", "cancelled", "archived"];
export const DEFAULT_MOBILE_STATUS: MobileStatus = "open";

/** Chip người xem thấy, đúng thứ tự spec. */
export function visibleMobileChips(opts: { canApprove: boolean; hasAi: boolean }): MobileChip[] {
  return ["today", "overdue", ...(opts.canApprove ? (["approvals"] as const) : []), "all", "focus", ...(opts.hasAi ? (["ai"] as const) : [])];
}

/** Chip đang chọn không còn (mất quyền / chưa tải tab AI) → Tất cả. */
export const mobileChipOrDefault = (chip: MobileChip, chips: readonly MobileChip[]): MobileChip => (chips.includes(chip) ? chip : DEFAULT_MOBILE_CHIP);

type MobileEntry = Parameters<typeof matchesPlanFacets>[0] & Pick<MyWorkEntry, "project">;

/** Việc thuộc trạng thái đang chọn trong bảng Lọc. */
export function matchesMobileStatus(entry: Pick<MyWorkEntry, "status" | "archived">, status: MobileStatus): boolean {
  if (status === "archived") return entry.archived === true;
  if (entry.archived) return false;
  if (status === "open") return !isClosedStatus(entry.status);
  if (status === "done") return entry.status === "DONE";
  return entry.status === "CANCELLED";
}

/** Nhóm theo hạn để xếp: 0 trễ (hạn trước hôm nay) · 1 hôm nay · 2 sắp tới · 3 không hạn. */
export function dueBucket(entry: Pick<MyWorkEntry, "deadline">, today: Ymd): 0 | 1 | 2 | 3 {
  if (!entry.deadline) return 3;
  if (entry.deadline < today) return 0;
  return entry.deadline === today ? 1 : 2;
}

/** Việc thuộc chip (chỉ 3 chip tính từ danh sách việc — Focus / Chờ tôi duyệt / AI có danh sách riêng). */
export function matchesMobileChip(entry: Pick<MyWorkEntry, "status" | "deadline" | "waiting">, chip: MobileChip, today: Ymd): boolean {
  if (chip === "all") return true;
  // OGS-311: Hôm nay gồm cả việc đang chờ đã tới ngày follow-up (nhãn "Follow-up").
  if (chip === "today") return entry.deadline === today || waitingGroupOf(entry, today) === "followUp";
  if (chip === "overdue") return !!entry.deadline && entry.deadline < today && !isClosedStatus(entry.status);
  return false;
}

const PRIORITY_RANK: Readonly<Record<MyWorkEntry["priority"], number>> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

/** So 2 việc theo thứ tự spec (trễ → hôm nay → sắp tới → không hạn). */
export function compareMobileEntries(
  a: Pick<MyWorkEntry, "deadline" | "deadlineTime" | "priority" | "title">,
  b: Pick<MyWorkEntry, "deadline" | "deadlineTime" | "priority" | "title">,
  today: Ymd,
): number {
  const bucket = dueBucket(a, today) - dueBucket(b, today);
  if (bucket !== 0) return bucket;
  if (a.deadline !== b.deadline) return (a.deadline ?? "") < (b.deadline ?? "") ? -1 : 1;
  if (a.deadlineTime !== b.deadlineTime) {
    if (!a.deadlineTime) return 1;
    if (!b.deadlineTime) return -1;
    return a.deadlineTime < b.deadlineTime ? -1 : 1;
  }
  const priority = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
  if (priority !== 0) return priority;
  return a.title.localeCompare(b.title, "vi");
}

export interface MobileFilters {
  status: MobileStatus;
  /** id dự án; null = mọi dự án. */
  project: string | null;
}

export const DEFAULT_MOBILE_FILTERS: MobileFilters = { status: DEFAULT_MOBILE_STATUS, project: null };

export interface MobileCounts {
  today: number;
  overdue: number;
  all: number;
}

export interface MobileListResult<E> {
  /** Việc của chip đang chọn, đã xếp (chip Chờ tôi duyệt / AI → rỗng). */
  entries: E[];
  counts: MobileCounts;
}

/** Áp bộ lọc (bảng Lọc + ô tìm) → đếm 3 chip → danh sách của chip đang chọn, đã xếp. */
export function buildMobileList<E extends MobileEntry>(
  entries: readonly E[],
  opts: { chip: MobileChip; filters: MobileFilters; facets: Pick<PlanFilters, "priorities" | "workspace" | "waiting">; search?: string; now: Date },
): MobileListResult<E> {
  const today = vnYmd(opts.now);
  const query = normalizeSearch(opts.search);
  const base = entries.filter(
    (e) =>
      matchesMobileStatus(e, opts.filters.status) &&
      matchesPlanFacets(e, opts.facets) &&
      (opts.filters.project === null || e.project?.id === opts.filters.project) &&
      matchesSearch(e, query),
  );
  const counts: MobileCounts = { today: 0, overdue: 0, all: base.length };
  for (const e of base) {
    if (matchesMobileChip(e, "today", today)) counts.today += 1;
    if (matchesMobileChip(e, "overdue", today)) counts.overdue += 1;
  }
  const list = base.filter((e) => matchesMobileChip(e, opts.chip, today)).sort((a, b) => compareMobileEntries(a, b, today));
  return { entries: list, counts };
}

/** Lựa chọn ô Dự án của bảng Lọc: dự án có trong việc đã tải (không trùng), xếp theo tên. */
export function mobileProjectOptions(entries: readonly Pick<MyWorkEntry, "project">[]): { id: string; name: string }[] {
  const byId = new Map<string, string>();
  for (const e of entries) if (e.project && !byId.has(e.project.id)) byId.set(e.project.id, e.project.name);
  return [...byId].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "vi"));
}

/** Dự án đang lọc không còn trong dữ liệu (đổi phạm vi) → bỏ lọc dự án. */
export function knownProjectFilter(project: string | null, options: readonly { id: string }[]): string | null {
  return project !== null && options.some((o) => o.id === project) ? project : null;
}
