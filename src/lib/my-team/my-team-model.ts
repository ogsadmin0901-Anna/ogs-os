// Team của tôi (OGS-224 — Anna chốt 23/12) — THUẦN, dùng chung server / client / test (my-team-model.test.ts).
//  - Team của Manager = nhân viên có "Quản lý trực tiếp" (hr_employee.managerId) là hồ sơ nhân sự của Manager đó. Dùng lại trường có
//    sẵn của hồ sơ nhân sự (OGS-21) — không thêm cột. Người làm People / Admin gán ở màn sửa hồ sơ nhân sự (/hr) — máy chủ chặn tự gán
//    chính mình và vòng lặp (src/actions/hr-employees.ts).
//  - Không hiện: nhân viên đã nghỉ (RESIGNED), chưa có tài khoản, tài khoản đã khoá.
//  - 3 số / người, theo việc người đó là người làm (assignee): Đang làm = chưa xong, chưa bỏ · Quá hạn = chưa xong, chưa bỏ, có hạn và
//    hạn trước hôm nay (giờ VN) · Xong tuần này = việc đang ở Xong, chuyển sang Xong từ 00:00 thứ Hai tuần này (giờ VN).
//  - Chỉ vai Commercial Manager (v63 "mgr") mở được — luật ở canOpenMyTeam (v63-frame-model.ts), API GET /api/team kiểm lại.

import { calendarWeekStart, vnInstant, vnToday } from "@/lib/calendar-time";

/** Đường dẫn API đọc team (route: src/app/api/team/route.ts). */
export const MY_TEAM_API = "/api/team";

/** Trạng thái việc không còn "đang làm": Xong, Đã bỏ. */
export const MY_TEAM_CLOSED_STATUSES = ["DONE", "CANCELLED"] as const;

export interface MyTeamCounts {
  /** Việc chưa xong, chưa bỏ. */
  active: number;
  /** Việc chưa xong, chưa bỏ, có hạn và hạn trước hôm nay. */
  overdue: number;
  /** Việc chuyển sang Xong từ thứ Hai tuần này. */
  doneThisWeek: number;
}

export interface MyTeamMember extends MyTeamCounts {
  userId: string;
  name: string;
  avatarUrl: string | null;
}

export interface MyTeamResponse {
  members: MyTeamMember[];
}

/** Hồ sơ nhân viên có quản lý trực tiếp là Manager (đọc từ DB, chưa lọc). */
export interface MyTeamEmployeeRow {
  status: string;
  user: { id: string; name: string; avatarUrl: string | null; accountStatus: string } | null;
}

/** Nhân viên còn hiện trong team: chưa nghỉ, có tài khoản, tài khoản chưa khoá. */
export function isTeamMemberVisible<R extends MyTeamEmployeeRow>(row: R): row is R & { user: NonNullable<R["user"]> } {
  return row.status !== "RESIGNED" && !!row.user && row.user.accountStatus !== "LOCKED";
}

/** Mốc bắt đầu "Xong tuần này": 00:00 thứ Hai tuần này, giờ VN. */
export function myTeamWeekStart(now: Date): Date {
  return vnInstant(calendarWeekStart(vnToday(now)), 0);
}

/**
 * Mốc "hạn trước hôm nay": ô hạn (deadline, kiểu ngày — lưu 00:00 UTC) nhỏ hơn mốc này là quá hạn. = 00:00 UTC của ngày hôm nay theo
 * giờ VN.
 */
export function myTeamOverdueBefore(now: Date): Date {
  return new Date(`${vnToday(now)}T00:00:00.000Z`);
}

/** Gộp số đếm theo người (thiếu = 0) và sắp theo tên (tiếng Việt), trùng tên theo mã tài khoản. */
export function buildMyTeamMembers(
  rows: readonly MyTeamEmployeeRow[],
  counts: { active: ReadonlyMap<string, number>; overdue: ReadonlyMap<string, number>; doneThisWeek: ReadonlyMap<string, number> },
): MyTeamMember[] {
  const seen = new Set<string>();
  const members: MyTeamMember[] = [];
  for (const row of rows) {
    if (!isTeamMemberVisible(row) || seen.has(row.user.id)) continue;
    seen.add(row.user.id);
    const id = row.user.id;
    members.push({
      userId: id,
      name: row.user.name,
      avatarUrl: row.user.avatarUrl,
      active: counts.active.get(id) ?? 0,
      overdue: counts.overdue.get(id) ?? 0,
      doneThisWeek: counts.doneThisWeek.get(id) ?? 0,
    });
  }
  const collator = new Intl.Collator("vi", { sensitivity: "base", numeric: true });
  return members.sort((a, b) => collator.compare(a.name, b.name) || (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0));
}

/** Đếm số việc khác nhau đã sang Xong trong tuần, theo người làm (1 việc chuyển Xong nhiều lần chỉ tính 1). */
export function countDoneByAssignee(rows: readonly { workItemId: string; assigneeId: string | null }[]): Map<string, number> {
  const seen = new Set<string>();
  const out = new Map<string, number>();
  for (const r of rows) {
    if (!r.assigneeId || seen.has(r.workItemId)) continue;
    seen.add(r.workItemId);
    out.set(r.assigneeId, (out.get(r.assigneeId) ?? 0) + 1);
  }
  return out;
}

/** Dòng có việc quá hạn → tô màu cảnh báo. */
export const hasOverdue = (m: Pick<MyTeamCounts, "overdue">): boolean => m.overdue > 0;
