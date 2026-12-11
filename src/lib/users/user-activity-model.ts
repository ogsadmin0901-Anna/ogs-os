// Cột "Hoạt động" của User Management (OGS-147). THUẦN — client + server; test: user-activity-model.test.ts.
//   Người: Online = có heartbeat (User.lastSeen, OS ping 60 giây khi tab đang xem) trong 5 phút; quá 5 phút → Offline kèm thời gian;
//          chưa có mốc nào → Chưa đăng nhập.
//   Agent: Đang chạy / Tắt theo luật Agent Hub (src/lib/agent-training/hub.ts — có báo trong 15 phút: token gọi OS / hồ sơ vai).
//   Bộ lọc Online gồm người Online + agent Đang chạy; Offline gồm người Offline / Chưa đăng nhập + agent Tắt.

import { isAgentRunning } from "@/lib/agent-training/hub";
import { vnParts, type DateInput } from "@/lib/locale-format";

/** Mốc Online của người (khớp Chat — actions/chat.ts getOnlineUsers, thẻ người dùng — actions/user-card.ts). */
export const USER_ONLINE_WINDOW_MS = 5 * 60_000;
/** Trang User Management tự làm mới mỗi chừng này (ms). */
export const ACTIVITY_REFRESH_MS = 60_000;

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

export type ActivityState = "online" | "offline" | "never" | "running" | "stopped";
export type ActivityFilter = "all" | "online" | "offline";
/** Sắp xếp theo lần hoạt động cuối: desc = mới nhất trước, asc = cũ nhất trước; null = không sắp (giữ thứ tự tên). */
export type ActivitySort = "desc" | "asc" | null;

export interface ActivityRow {
  isAgent: boolean;
  /** Lần hoạt động cuối, ISO; null = chưa bao giờ. */
  lastActiveAt: string | null;
}

const toMs = (value: DateInput | null): number | null => {
  if (value === null) return null;
  const ms = new Date(value).getTime();
  return Number.isNaN(ms) ? null : ms;
};

/** Mốc mới nhất trong các mốc (bỏ null); không có → null. Agent: token còn hạn + hồ sơ vai (như Agent Hub). */
export function latestDate(dates: ReadonlyArray<Date | null | undefined>): Date | null {
  let best: Date | null = null;
  for (const d of dates) if (d && !Number.isNaN(d.getTime()) && (!best || d.getTime() > best.getTime())) best = d;
  return best;
}

/** Trạng thái hiện của 1 dòng tại thời điểm `now`. */
export function activityState(row: ActivityRow, now: Date): ActivityState {
  if (row.isAgent) return isAgentRunning(row.lastActiveAt, now) ? "running" : "stopped";
  const at = toMs(row.lastActiveAt);
  if (at === null) return "never";
  return now.getTime() - at <= USER_ONLINE_WINDOW_MS ? "online" : "offline";
}

/** Online (người Online / agent Đang chạy) — còn lại tính Offline. */
export const isOnlineState = (state: ActivityState): boolean => state === "online" || state === "running";

export function matchesActivityFilter(row: ActivityRow, filter: ActivityFilter, now: Date): boolean {
  if (filter === "all") return true;
  return isOnlineState(activityState(row, now)) === (filter === "online");
}

/** Số đếm cho bộ lọc nhanh "Tất cả · Online · Offline". */
export function countByActivity(rows: readonly ActivityRow[], now: Date): Record<ActivityFilter, number> {
  const online = rows.filter((r) => isOnlineState(activityState(r, now))).length;
  return { all: rows.length, online, offline: rows.length - online };
}

/** Bấm tiêu đề cột: chưa sắp → mới nhất trước → cũ nhất trước → bỏ sắp. */
export function nextActivitySort(sort: ActivitySort): ActivitySort {
  return sort === null ? "desc" : sort === "desc" ? "asc" : null;
}

/** Sắp theo lần hoạt động cuối; "Chưa đăng nhập" (không có mốc) luôn ở cuối. Giữ thứ tự cũ khi bằng nhau. Không đổi mảng gốc. */
export function sortByActivity<T extends ActivityRow>(rows: readonly T[], sort: ActivitySort): T[] {
  if (sort === null) return [...rows];
  const sign = sort === "desc" ? -1 : 1;
  return rows
    .map((row, index) => ({ row, index, at: toMs(row.lastActiveAt) }))
    .sort((a, b) => {
      if (a.at === null || b.at === null) return a.at === b.at ? a.index - b.index : a.at === null ? 1 : -1;
      return (a.at - b.at) * sign || a.index - b.index;
    })
    .map((x) => x.row);
}

/**
 * Nhãn lần hoạt động cuối: < 24 giờ → "x phút / giờ trước"; hôm qua (theo giờ VN) → "Hôm qua HH:mm"; cũ hơn → "dd/MM HH:mm"
 * (khác năm thì kèm năm). Nơi hiển thị tự dịch + định dạng giờ (locale-format).
 */
export type LastActiveLabel =
  | { kind: "minutes"; value: number }
  | { kind: "hours"; value: number }
  | { kind: "yesterday" }
  | { kind: "date"; sameYear: boolean };

export function lastActiveLabel(lastActiveAt: DateInput, now: Date): LastActiveLabel {
  const diff = Math.max(0, now.getTime() - new Date(lastActiveAt).getTime());
  if (diff < 60 * MINUTE_MS) return { kind: "minutes", value: Math.max(1, Math.floor(diff / MINUTE_MS)) };
  if (diff < DAY_MS) return { kind: "hours", value: Math.floor(diff / (60 * MINUTE_MS)) };
  const at = vnParts(lastActiveAt);
  const yesterday = vnParts(new Date(now.getTime() - DAY_MS));
  const today = vnParts(now);
  if (at && yesterday && at.year === yesterday.year && at.month === yesterday.month && at.day === yesterday.day) return { kind: "yesterday" };
  return { kind: "date", sameYear: !!at && !!today && at.year === today.year };
}

/** Email liên hệ: email ở /profile, không có thì email công việc trong hồ sơ nhân viên (OGS-147 Q1). */
export function contactEmailOf(profileEmail: string | null | undefined, workEmail: string | null | undefined): string | null {
  return profileEmail?.trim() || workEmail?.trim() || null;
}
