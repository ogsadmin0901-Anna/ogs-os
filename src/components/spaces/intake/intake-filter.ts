// Bộ lọc tab Discovery (thuần, không React) — cùng state / URL với Backlog (useBacklogFilters), khác Backlog ở 3 điểm:
//  1. Không lọc theo Version (đề xuất chưa gắn version được) / Người phụ trách: ?version= / ?manager= trên URL bị bỏ qua và KHÔNG
//     tính là đang lọc.
//  2. Ô tìm kiếm khớp cả mã (APP-12, "app-1" → APP-1x) ngoài tiêu đề.
//  3. Epic "none" (DISCOVERY_FILTER_NONE) = chưa gắn Epic.
// Lọc theo người = CHỈ người phụ trách (PIC), như Backlog — người đề xuất / người tạo không tính (owner 2026-10-23).
import { ALL, countActiveFilters, matchesBacklogFilters, type BacklogFilters } from "@/lib/backlog-filter";
import { DISCOVERY_FILTER_NONE } from "@/lib/validations/intake";
import type { IntakeItem } from "./types";

/** Bộ lọc áp cho Discovery: bỏ Version + Người phụ trách (thanh lọc Discovery không có 2 ô này). */
export function discoveryFilters(f: BacklogFilters): BacklogFilters {
  return f.releaseId === ALL && f.managers.length === 0 ? f : { ...f, releaseId: ALL, managers: [] };
}

/** Số bộ lọc đang bật trên Discovery (không tính Version). */
export function countIntakeFilters(f: BacklogFilters): number {
  return countActiveFilters(discoveryFilters(f));
}

/** Từ khoá trông như mã việc ("app-12", "APP-1") và khớp đầu mã `key`. */
function matchesKey(query: string, key: string | null): boolean {
  if (!key || !query.includes("-")) return false;
  return key.toLowerCase().startsWith(query);
}

/** 1 dòng Discovery có khớp bộ lọc không. `key` = "APP-12" của dòng (null khi chưa có số). */
export function matchIntake(item: IntakeItem, filters: BacklogFilters, key: string | null): boolean {
  let f = discoveryFilters(filters);
  const query = f.query.trim().toLowerCase();
  if (query && matchesKey(query, key)) f = { ...f, query: "" };
  if (f.epicId === DISCOVERY_FILTER_NONE) {
    if (item.parent !== null) return false;
    f = { ...f, epicId: ALL };
  }
  return matchesBacklogFilters(item, f);
}

/** Tổng điểm (story point) của các dòng. */
export function sumPoints(items: readonly Pick<IntakeItem, "points">[]): number {
  return items.reduce((sum, item) => sum + (item.points || 0), 0);
}
