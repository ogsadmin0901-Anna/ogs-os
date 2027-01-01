import { isSystemUsername } from "@/lib/system-users";
import { isLateCheckIn } from "@/lib/attendance/attendance-model";
import { daysOfMonth, isoWeekdayOfYmd } from "@/lib/attendance/attendance-rules-model";
import { vnParts } from "@/lib/vn-time";

// OGS-423 — luật THUẦN của tab 7 Chấm công & OT (test: attendance-team-model.test.ts):
//  - Quản lý trực tiếp HỢP LỆ (D6): Employee.managerId trỏ tới hồ sơ chưa Nghỉ việc, có tài khoản đang hoạt động (chưa khoá), không phải
//    tài khoản hệ thống / Bot. Không cần vai Quản lý. Không hợp lệ → coi như chưa có quản lý (chặn gửi OT / chỉnh công).
//  - Báo cáo theo ngày: Vào trễ (cùng luật isLateCheckIn — mọi ngày có IN), Về sớm (ngày làm việc, OUT trước giờ ra ca), Quên Check Out
//    (ngày đã qua có IN mà chưa OUT), Chưa chấm công (ngày làm việc đã qua, không có dòng chấm — KHÔNG coi là Nghỉ, không tính là 0).
//    Bất thường = tổng 4 loại trên. Nghỉ phép: chưa có dữ liệu (D7) → null.

// ---------- Quản lý trực tiếp ----------

export interface ManagerFacts {
  /** EmployeeStatus của hồ sơ quản lý: PROBATION | ACTIVE | RESIGNED. */
  employeeStatus: string;
  user: { id: string; accountStatus: string; locked: boolean; role: string; username: string } | null;
}

/** Lý do không có quản lý hợp lệ (dùng cho danh sách lệch). */
export type ManagerGap = "none" | "resigned" | "no_account" | "locked" | "bot";

export function managerGapOf(m: ManagerFacts | null | undefined): ManagerGap | null {
  if (!m) return "none";
  if (m.employeeStatus === "RESIGNED") return "resigned";
  if (!m.user) return "no_account";
  if (m.user.role === "SYSTEM" || isSystemUsername(m.user.username)) return "bot";
  if (m.user.locked || m.user.accountStatus !== "ACTIVE") return "locked";
  return null;
}

/** Tài khoản quản lý trực tiếp hợp lệ; không hợp lệ → null. */
export function validManagerUserId(m: ManagerFacts | null | undefined): string | null {
  return managerGapOf(m) === null ? (m?.user?.id ?? null) : null;
}

// ---------- Báo cáo theo ngày ----------

export interface DayRuleSettings {
  workWeekdays: readonly number[];
  shiftStartMin: number;
  graceMinutes: number;
  shiftEndMin: number;
}

export interface DayLog {
  /** "YYYY-MM-DD" (ngày công). */
  date: string;
  checkInAt: Date;
  checkOutAt: Date | null;
}

export type DayKind = "workday" | "weekend" | "holiday";

export interface DayDetail {
  date: string;
  kind: DayKind;
  check_in_at: string | null;
  check_out_at: string | null;
  late: boolean;
  early: boolean;
  missing_out: boolean;
  /** Ngày làm việc đã qua, không có dòng chấm công ("Chưa chấm công"). */
  unmarked: boolean;
  /** Ngày sau hôm nay. */
  future: boolean;
  /** Ngày ngoài thời gian làm việc của nhân viên (trước ngày vào / sau ngày nghỉ việc). */
  inactive: boolean;
}

export interface DayStats {
  late: number;
  early: number;
  missing_out: number;
  unmarked: number;
  anomalies: number;
}

const vnMinuteOf = (d: Date) => {
  const p = vnParts(d);
  return p.hour * 60 + p.minute;
};

/**
 * Chi tiết từng ngày của 1 người trong kỳ "YYYY-MM". `todayYmd` = hôm nay giờ VN: ngày sau hôm nay không đánh dấu; hôm nay chưa chấm
 * không tính Chưa chấm công (ngày chưa hết), chưa OUT không tính Quên Check Out. activeFrom / activeTo: ngày vào làm / nghỉ việc (null =
 * không giới hạn) — ngoài khoảng đó không tính Chưa chấm công.
 */
export function dayDetailsOf(input: {
  period: string;
  logs: readonly DayLog[];
  settings: DayRuleSettings;
  holidays: ReadonlySet<string>;
  todayYmd: string;
  activeFrom?: string | null;
  activeTo?: string | null;
}): DayDetail[] {
  const { settings } = input;
  const byDate = new Map(input.logs.map((l) => [l.date, l]));
  const late = { shiftStartMin: settings.shiftStartMin, graceMinutes: settings.graceMinutes };
  const days = daysOfMonth(Number(input.period.slice(0, 4)), Number(input.period.slice(5, 7)));
  return days.map((date): DayDetail => {
    const kind: DayKind = input.holidays.has(date) ? "holiday" : settings.workWeekdays.includes(isoWeekdayOfYmd(date)) ? "workday" : "weekend";
    const log = byDate.get(date) ?? null;
    const future = date > input.todayYmd;
    const past = date < input.todayYmd;
    const inactive = (!!input.activeFrom && date < input.activeFrom) || (!!input.activeTo && date > input.activeTo);
    return {
      date,
      kind,
      check_in_at: log ? log.checkInAt.toISOString() : null,
      check_out_at: log?.checkOutAt ? log.checkOutAt.toISOString() : null,
      late: !!log && isLateCheckIn(log.checkInAt, late),
      early: !!log?.checkOutAt && kind === "workday" && vnMinuteOf(log.checkOutAt) < settings.shiftEndMin,
      missing_out: !!log && !log.checkOutAt && past,
      unmarked: !log && kind === "workday" && past && !inactive,
      future,
      inactive,
    };
  });
}

export function dayStatsOf(details: readonly DayDetail[]): DayStats {
  const count = (pick: (d: DayDetail) => boolean) => details.reduce((n, d) => n + (pick(d) ? 1 : 0), 0);
  const stats = { late: count((d) => d.late), early: count((d) => d.early), missing_out: count((d) => d.missing_out), unmarked: count((d) => d.unmarked) };
  return { ...stats, anomalies: stats.late + stats.early + stats.missing_out + stats.unmarked };
}

/** Dòng chấm công thô → DayLog (work_date UTC-midnight → "YYYY-MM-DD"). */
export function dayLogOf(r: { workDate: Date; checkInAt: Date; checkOutAt: Date | null }): DayLog {
  return { date: r.workDate.toISOString().slice(0, 10), checkInAt: r.checkInAt, checkOutAt: r.checkOutAt };
}

// ---------- Kỳ dữ liệu của file HR Master (AC7) ----------

/** Từ ngày – đến ngày của kỳ "YYYY-MM": ngày đầu / ngày cuối tháng. */
export function periodRangeOf(period: string): { from: string; to: string } {
  const y = Number(period.slice(0, 4));
  const m = Number(period.slice(5, 7));
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${period}-01`, to: `${period}-${String(last).padStart(2, "0")}` };
}

/** "YYYY-MM-DD" → "DD/MM/YYYY". */
export function vnDateLabel(ymd: string): string {
  return `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;
}
