import type { Ymd } from "@/lib/calendar-time";
import { dueInstant, isOnTime, pctOf } from "@/lib/ceo/ceo-tasks-model";
import { teamDepartmentIds, type ScopeDepartment, type ScopeEmployee } from "@/lib/my-work-scope-model";
import { ymdInWorkloadPeriod, type WorkloadPeriod } from "@/lib/workload-period-model";
import type { MyWorkScope } from "@/lib/my-work-types";

// OGS-316 — Workload theo PIC (Việc của tôi → chế độ Workload). LUẬT TÍNH DÙNG CHUNG, THUẦN (test: workload-model.test.ts). Số đếm của
// bảng / thẻ VÀ danh sách mở ra khi bấm 1 số đều đi qua `matchesWorkloadMetric` (qua `workloadTasks` / `summarizeWorkload`) trên CÙNG tập
// việc server nạp (src/lib/workload-server.ts) → số luôn khớp danh sách.
//  - Việc được tính: việc chính (WorkItem — việc con là bảng Subtask riêng nên không vào), không Huỷ, không Riêng tư, PIC (= người làm)
//    là thành viên trong phạm vi (danh sách thành viên đã bỏ tài khoản Agent). Việc đổi PIC → tính cho PIC hiện tại.
//  - Đang mở = Chưa làm / Đang làm / Bị chặn (số hiện tại).
//  - Quá hạn = việc đang mở có Hạn hiện tại đã qua (dueInstant: chỉ ngày → hết 23:59 giờ VN ngày đó, tức "Hạn trước hôm nay"; có giờ → qua
//    giờ đó — cùng luật cờ Quá hạn của Việc của tôi, isOverdueEntry). Số hiện tại.
//  - Chờ duyệt = trạng thái Chờ duyệt (OGS-172). Số hiện tại.
//  - % đúng hạn (theo kỳ): mẫu số = việc Hoàn thành có Deadline gốc (originalDueDate) trong kỳ; tử số = mốc xong ≤ 23:59 VN của Deadline
//    gốc. Mốc xong = completionMark của tab CEO (lúc nộp duyệt nếu có qua Chờ duyệt). Dời Hạn không làm đẹp số. Việc xong không có
//    Deadline gốc → không tính. Mẫu số 0 → null (giao diện "—").
//  - Thành viên: Team = Trưởng phòng trên Sơ đồ tổ chức, gồm phòng con; người thuộc nhiều phòng tính theo PHÒNG CHÍNH (khác phạm vi Team
//    của danh sách việc — có tính kiêm nhiệm). Toàn công ty = mọi tài khoản người còn hoạt động. Hiện cả người có 0 việc.

export type WorkloadScope = Exclude<MyWorkScope, "mine">;
export type WorkloadMetric = "open" | "overdue" | "review" | "onTime";
export const WORKLOAD_METRICS: readonly WorkloadMetric[] = ["open", "overdue", "review", "onTime"];
export const isWorkloadMetric = (v: unknown): v is WorkloadMetric => typeof v === "string" && (WORKLOAD_METRICS as readonly string[]).includes(v);

/** Trạng thái "Đang mở" của Workload (không gồm Chờ duyệt — đó là số riêng). */
export const WORKLOAD_OPEN_STATUSES = ["TODO", "IN_PROGRESS", "BLOCKED"] as const;
const OPEN: ReadonlySet<string> = new Set(WORKLOAD_OPEN_STATUSES);

type DateLike = Date | string | null | undefined;

/** Ngày lịch của cột @db.Date (UTC-midnight) hoặc chuỗi "YYYY-MM-DD…". */
export function ymdOfDateColumn(value: DateLike): Ymd | null {
  if (value == null) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

export interface WorkloadFact {
  id: string;
  status: string;
  assigneeId: string | null;
  isPrivate: boolean;
  /** Hạn hiện tại (ngày) + Hạn có giờ. */
  deadline: DateLike;
  deadlineAt: DateLike;
  /** Deadline gốc (ngày). */
  originalDueDate: DateLike;
  /** Mốc xong (completionMark) — chỉ cần cho việc Hoàn thành. */
  mark: Date | null;
}

export interface WorkloadContext {
  /** Thành viên trong phạm vi (PIC được tính). */
  members: ReadonlySet<string>;
  now: Date;
  period: Pick<WorkloadPeriod, "start" | "end">;
}

/** Việc có được tính vào Workload không (chưa xét số nào). */
export function isWorkloadTask(fact: Pick<WorkloadFact, "status" | "isPrivate" | "assigneeId">, members: ReadonlySet<string>): boolean {
  return fact.status !== "CANCELLED" && !fact.isPrivate && fact.assigneeId !== null && members.has(fact.assigneeId);
}

/** Hạn thật của Deadline gốc: hết 23:59:59.999 giờ VN ngày đó. */
export const originalDueInstant = (fact: Pick<WorkloadFact, "originalDueDate">): Date | null => dueInstant({ deadline: fact.originalDueDate });

/** Xong đúng hạn so với Deadline gốc (cùng isOnTime của tab CEO, chỉ đổi hạn so sánh). */
export function isOnTimeByOriginal(fact: Pick<WorkloadFact, "status" | "originalDueDate" | "mark">): boolean {
  return isOnTime({ status: fact.status, due: originalDueInstant(fact), mark: fact.mark });
}

/** Việc có thuộc 1 số của Workload không — HÀM LỌC DUY NHẤT cho cả số đếm và danh sách. */
export function matchesWorkloadMetric(fact: WorkloadFact, metric: WorkloadMetric, ctx: WorkloadContext): boolean {
  if (!isWorkloadTask(fact, ctx.members)) return false;
  switch (metric) {
    case "open":
      return OPEN.has(fact.status);
    case "overdue": {
      if (!OPEN.has(fact.status)) return false;
      const due = dueInstant(fact);
      return due !== null && due.getTime() < ctx.now.getTime();
    }
    case "review":
      return fact.status === "IN_REVIEW";
    case "onTime": {
      if (fact.status !== "DONE") return false;
      const ymd = ymdOfDateColumn(fact.originalDueDate);
      return ymd !== null && ymdInWorkloadPeriod(ymd, ctx.period);
    }
  }
}

/** Việc của 1 PIC thuộc 1 số (danh sách mở ra khi bấm số) — giữ thứ tự đầu vào. */
export function workloadTasks<T extends WorkloadFact>(facts: readonly T[], picId: string, metric: WorkloadMetric, ctx: WorkloadContext): T[] {
  return facts.filter((f) => f.assigneeId === picId && matchesWorkloadMetric(f, metric, ctx));
}

export interface WorkloadMember {
  userId: string;
  name: string;
  avatarUrl: string | null;
}

export interface WorkloadRow extends WorkloadMember {
  open: number;
  overdue: number;
  review: number;
  /** Tử số / mẫu số của % đúng hạn. */
  onTimeDone: number;
  onTimeTotal: number;
  /** null = mẫu số 0 ("—"). */
  onTimePct: number | null;
}

/** 4 số cho mỗi thành viên (kể cả người 0 việc). Xếp Đang mở giảm dần, rồi tên (tiếng Việt), rồi id. */
export function summarizeWorkload(members: readonly WorkloadMember[], facts: readonly WorkloadFact[], ctx: WorkloadContext): WorkloadRow[] {
  const rows = new Map<string, WorkloadRow>(
    members.map((m) => [m.userId, { ...m, open: 0, overdue: 0, review: 0, onTimeDone: 0, onTimeTotal: 0, onTimePct: null }]),
  );
  for (const f of facts) {
    const row = f.assigneeId ? rows.get(f.assigneeId) : undefined;
    if (!row) continue;
    if (matchesWorkloadMetric(f, "open", ctx)) row.open += 1;
    if (matchesWorkloadMetric(f, "overdue", ctx)) row.overdue += 1;
    if (matchesWorkloadMetric(f, "review", ctx)) row.review += 1;
    if (matchesWorkloadMetric(f, "onTime", ctx)) {
      row.onTimeTotal += 1;
      if (isOnTimeByOriginal(f)) row.onTimeDone += 1;
    }
  }
  return sortWorkloadRows([...rows.values()].map((r) => ({ ...r, onTimePct: pctOf(r.onTimeDone, r.onTimeTotal) })));
}

export function sortWorkloadRows<T extends Pick<WorkloadRow, "open" | "name" | "userId">>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => b.open - a.open || a.name.localeCompare(b.name, "vi") || a.userId.localeCompare(b.userId));
}

/** Chữ của ô %: "85% (17/20)"; mẫu số 0 → "—". */
export function formatOnTime(row: Pick<WorkloadRow, "onTimeDone" | "onTimeTotal" | "onTimePct">): string {
  return row.onTimePct === null ? "—" : `${row.onTimePct}% (${row.onTimeDone}/${row.onTimeTotal})`;
}

// ---------- Thành viên ----------

/**
 * Thành viên Workload phạm vi Team của Trưởng phòng `userId`: nhân viên chưa nghỉ có tài khoản, PHÒNG CHÍNH thuộc phòng tôi làm Trưởng
 * phòng hoặc phòng con (kiêm nhiệm không tính — người nhiều team tính theo team chính) + chính tôi. Không là Trưởng phòng nào → rỗng.
 */
export function workloadTeamUserIds(departments: readonly ScopeDepartment[], employees: readonly ScopeEmployee[], userId: string): string[] {
  const team = teamDepartmentIds(departments, userId);
  if (team.size === 0) return [];
  const ids = new Set<string>([userId]);
  for (const e of employees) {
    if (!e.userId || e.status === "RESIGNED") continue;
    if (e.departmentId !== null && team.has(e.departmentId)) ids.add(e.userId);
  }
  return [...ids];
}

// ---------- Danh sách việc gửi xuống giao diện ----------

export interface WorkloadTaskRow {
  id: string;
  code: string;
  title: string;
  status: string;
  /** Link mở việc; null = không mở được. */
  href: string | null;
  /** Hạn hiện tại (YYYY-MM-DD) + giờ "HH:mm" nếu có. */
  deadline: Ymd | null;
  deadlineTime: string | null;
  originalDueDate: Ymd | null;
  /** Chỉ danh sách %: true = trễ so với Deadline gốc. Danh sách khác: null. */
  late: boolean | null;
  spaceName: string | null;
}

export interface WorkloadData {
  scope: WorkloadScope;
  period: WorkloadPeriod;
  today: Ymd;
  rows: WorkloadRow[];
  /** Vượt trần an toàn số việc đọc (số có thể thiếu). */
  capped: boolean;
}

export interface WorkloadList {
  scope: WorkloadScope;
  period: WorkloadPeriod;
  metric: WorkloadMetric;
  pic: WorkloadMember;
  tasks: WorkloadTaskRow[];
  capped: boolean;
}

/** Thứ tự danh sách: số % theo Deadline gốc, số khác theo Hạn hiện tại — hạn sớm trước, chưa có hạn cuối, rồi mã. */
export function sortWorkloadTasks<T extends Pick<WorkloadTaskRow, "deadline" | "originalDueDate" | "code">>(tasks: readonly T[], metric: WorkloadMetric): T[] {
  const key = (t: T) => (metric === "onTime" ? t.originalDueDate : t.deadline) ?? "9999-12-31";
  return [...tasks].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : a.code.localeCompare(b.code)));
}
