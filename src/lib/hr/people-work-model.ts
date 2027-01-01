// OGS-418 — People Studio V1 · Tab 2 "Công việc" (/hr/work). THUẦN (máy chủ + trình duyệt + test: people-work-model.test.ts). Lớp DB:
// people-work-server.ts. Giao diện: src/components/hr/people-work-tab.tsx. Dựng theo mẫu tab Công việc của FIN (OGS-396 — fin-work-model.ts),
// dùng lại luật kỳ / thẻ / nhóm / lọc của FIN + Client Studio (chỉ import, KHÔNG sửa 2 màn đó). Luật (spec OGS-418 v2):
//  - Việc của tab = việc khối Nhân sự (work_item.area = PEOPLE) người xem đọc được. KHÔNG lấy việc Tài chính trong space HR & FIN (AC2).
//    Không có bảng việc riêng: cùng dòng work_item với Việc của tôi → sửa 1 nơi, 2 nơi cùng đổi (AC1).
//  - Kỳ Ngày / Tuần / Tháng như Công việc V3: việc vào kỳ khi có Deadline / Ngày làm trong kỳ (clientWorkPlace).
//  - 4 thẻ Cần làm / Đang làm / Hoàn thành / Quá hạn + thanh tiến độ tổng: máy chủ đếm trên MỌI việc có ngày trong KỲ ĐANG CHỌN (không theo
//    bộ lọc, không đếm việc chưa có ngày — AC4). Tiến độ = Hoàn thành / tổng việc có ngày trong kỳ, % làm tròn xuống.
//  - Việc chưa có ngày → nhóm "Backlog – chưa có ngày" ở CUỐI danh sách (khác FIN chỉ báo 1 dòng), không vào thẻ số / tiến độ (AC4).
//  - Quá hạn = chưa đóng và quá hạn (luật quá hạn của V3) → tô đỏ.
//  - Bộ lọc ở trình duyệt (chỉ lọc dòng, không đổi số): ô tìm, Trạng thái, Ưu tiên + bấm thẻ. Không có Brand (Anna chốt 01/01/2027).
//  - Nhóm theo PIC như FIN (groupClientWork "pic"), mỗi nhóm hoàn thành / tổng.
//  - Quyền: vào tab = cổng People hiện có (requireHrDirectory*). Tick / kéo / tạo việc = quyền sửa / tạo việc đang có (máy chủ kiểm lại ở
//    complete-task / moveKanbanTask / tạo việc); bot (role SYSTEM) chỉ xem.

import type { WorkItemStatus } from "@prisma/client";
import { isPlanView, type PlanRange, type PlanView } from "@/lib/my-work-plan-model";
import { isYmd, type Ymd } from "@/lib/calendar-time";
import type { V3Mode } from "@/lib/my-work-v3-model";
import type { WorkAreaValue } from "@/lib/tasks/task-area-model";
import type { BlockEntry } from "@/lib/my-work-group-model";
import { clientWorkPlace, groupClientWork, matchesClientWorkSearch, matchesClientWorkStatus, type ClientWorkGroup, type ClientWorkStatusFilter } from "@/lib/crm/clients-work-model";
import { FIN_ALL, buildFinWorkCounts, isFinWorkOverdue, matchesFinWorkCard, type FinPriorityFilter, type FinWorkCardFilter, type FinWorkCountRow, type FinWorkCounts, type FinWorkFilterable } from "@/lib/finance/fin-work-model";

// ---------- Phạm vi + quyền ----------

/** Khối việc của tab — chỉ Nhân sự (PO chốt Q1 = A). */
export const PEOPLE_WORK_AREA = "PEOPLE" as const satisfies WorkAreaValue;

/** Điều kiện khối việc (AND với quyền đọc việc ở máy chủ). */
export const peopleWorkAreaWhere = (): { area: typeof PEOPLE_WORK_AREA } => ({ area: PEOPLE_WORK_AREA });

/** Việc thuộc tab? (máy chủ kiểm lại trước khi đổi trạng thái từ tab). */
export const isPeopleWorkArea = (area: string | null | undefined): boolean => area === PEOPLE_WORK_AREA;

/** Người xem được tick / kéo / tạo việc ở tab (giao diện + máy chủ). Bot chỉ xem; quyền sửa từng việc do luồng sửa việc có sẵn kiểm. */
export const canEditPeopleWork = (role: string | null | undefined): boolean => !!role && role !== "SYSTEM";

/** Câu lỗi máy chủ (bảng dịch: src/i18n/server-error-sources.ts — readOnly dùng chung câu của Client Studio). */
export const PEOPLE_WORK_MSG = {
  readOnly: "Bạn chỉ có quyền xem việc ở tab này, không đổi trạng thái được",
  notInScope: "Việc này không thuộc tab Công việc của Nhân sự",
} as const;

// ---------- Thẻ số + tiến độ ----------

export type PeopleWorkCounts = FinWorkCounts;

/** 4 thẻ + tổng: chỉ việc có ngày trong kỳ (việc chưa có ngày / Đã hủy không tính). */
export const buildPeopleWorkCounts = (rows: readonly FinWorkCountRow[], range: PlanRange, today: Ymd, now: Date): PeopleWorkCounts =>
  buildFinWorkCounts(rows, range, today, now);

export interface PeopleWorkProgress {
  done: number;
  total: number;
  /** done ÷ total, làm tròn xuống; total 0 → 0. */
  percent: number;
}

/** Thanh tiến độ tổng của KỲ ĐANG CHỌN (cùng số với thẻ — không theo bộ lọc). */
export function peopleWorkProgress(counts: Pick<PeopleWorkCounts, "done" | "total">): PeopleWorkProgress {
  return { done: counts.done, total: counts.total, percent: counts.total > 0 ? Math.floor((counts.done * 100) / counts.total) : 0 };
}

export const isPeopleWorkOverdue = (e: Pick<FinWorkCountRow, "status" | "deadline" | "deadlineTime">, now: Date): boolean => isFinWorkOverdue(e, now);

// ---------- Bộ lọc ở trình duyệt (không đổi số) ----------

export interface PeopleWorkFilter {
  card: FinWorkCardFilter;
  search: string;
  status: ClientWorkStatusFilter;
  priority: FinPriorityFilter;
}

export const DEFAULT_PEOPLE_WORK_FILTER: PeopleWorkFilter = { card: "all", search: "", status: "all", priority: FIN_ALL };

export type PeopleWorkFilterable = FinWorkFilterable & BlockEntry;

export function matchesPeopleWorkFilter(e: PeopleWorkFilterable, f: PeopleWorkFilter, now: Date): boolean {
  return (
    matchesFinWorkCard(e, f.card, now) &&
    matchesClientWorkStatus(e, f.status) &&
    matchesClientWorkSearch(e, f.search) &&
    (f.priority === FIN_ALL || e.priority === f.priority)
  );
}

export const isPeopleWorkFiltered = (f: PeopleWorkFilter): boolean =>
  f.card !== "all" || f.search.trim() !== "" || f.status !== "all" || f.priority !== FIN_ALL;

export interface PeopleWorkView<E> {
  /** Việc có ngày trong kỳ khớp lọc + ngày xếp (List / Kanban / Lịch). */
  dated: { entry: E; day: Ymd }[];
  /** Việc chưa có ngày khớp lọc → nhóm Backlog cuối danh sách. */
  backlog: E[];
}

/** Áp kỳ + bộ lọc. Thẻ "Quá hạn" / "Hoàn thành"… lọc cả Backlog (việc chưa có ngày không bao giờ quá hạn). */
export function viewPeopleWork<E extends PeopleWorkFilterable>(entries: readonly E[], f: PeopleWorkFilter, range: PlanRange, today: Ymd, now: Date): PeopleWorkView<E> {
  const out: PeopleWorkView<E> = { dated: [], backlog: [] };
  for (const e of entries) {
    if (!matchesPeopleWorkFilter(e, f, now)) continue;
    const place = clientWorkPlace(e, range, today);
    if (place?.kind === "dated") out.dated.push({ entry: e, day: place.day });
    else if (place?.kind === "noDate") out.backlog.push(e);
  }
  return out;
}

export const PEOPLE_BACKLOG_KEY = "backlog";

export interface PeopleWorkGroups<E> {
  /** Nhóm theo PIC (tên A–Z, "Chưa giao" cuối) — chỉ việc có ngày trong kỳ. */
  pic: ClientWorkGroup<E>[];
  /** Nhóm "Backlog – chưa có ngày" (luôn ở cuối); null = không có việc chưa có ngày. */
  backlog: ClientWorkGroup<E> | null;
}

/** Nhóm của List: PIC như FIN + nhóm Backlog cuối (trong nhóm: cùng thứ tự V3 — quá hạn trước, hạn gần, ưu tiên). */
export function groupPeopleWork<E extends PeopleWorkFilterable>(view: PeopleWorkView<E>, today: Ymd, now: Date): PeopleWorkGroups<E> {
  const pic = groupClientWork({ dated: view.dated, noDate: [] }, "pic", now);
  const [all] = groupClientWork({ dated: view.backlog.map((entry) => ({ entry, day: today })), noDate: [] }, "none", now);
  return { pic, backlog: all ? { ...all, key: PEOPLE_BACKLOG_KEY } : null };
}

/** Ngày có việc (chấm trên lịch nhỏ bên trái). */
export function peopleWorkMarkedDays(dated: readonly { day: Ymd }[]): Set<Ymd> {
  return new Set(dated.map((d) => d.day));
}

/** Trạng thái sau khi đè tại chỗ (tick / kéo) — giữ nguyên mọi trường khác của việc. */
export function withStatusOverrides<E extends { status: WorkItemStatus }>(entries: readonly E[], keyOf: (e: E) => string, overrides: ReadonlyMap<string, WorkItemStatus>): E[] {
  if (overrides.size === 0) return [...entries];
  return entries.map((e) => {
    const s = overrides.get(keyOf(e));
    return s ? { ...e, status: s } : e;
  });
}

// ---------- Lựa chọn lưu của người xem ----------

/** Cookie riêng của tab (máy chủ đọc để tải đúng kỳ ngay lượt đầu) — khác cookie FIN / Client Studio / Công việc V3. */
export const PEOPLE_WORK_PREFS_COOKIE = "ogs_people_work";

export const PEOPLE_WORK_MODES = ["list", "kanban", "calendar"] as const satisfies readonly V3Mode[];
export type PeopleWorkMode = (typeof PEOPLE_WORK_MODES)[number];
export const isPeopleWorkMode = (v: unknown): v is PeopleWorkMode => typeof v === "string" && (PEOPLE_WORK_MODES as readonly string[]).includes(v);

export interface PeopleWorkPrefs {
  view: PlanView;
  mode: PeopleWorkMode;
}

/** Mặc định: kỳ Tuần, dạng Danh sách (như FIN). */
export const DEFAULT_PEOPLE_WORK_PREFS: PeopleWorkPrefs = { view: "week", mode: "list" };

export function parsePeopleWorkPrefs(raw: string | null | undefined): PeopleWorkPrefs {
  let obj: Record<string, unknown> = {};
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw.startsWith("%7B") || raw.startsWith("%7b") ? decodeURIComponent(raw) : raw);
      if (parsed && typeof parsed === "object") obj = parsed as Record<string, unknown>;
    } catch {
      obj = {};
    }
  }
  return {
    view: isPlanView(obj.view) ? obj.view : DEFAULT_PEOPLE_WORK_PREFS.view,
    mode: isPeopleWorkMode(obj.mode) ? obj.mode : DEFAULT_PEOPLE_WORK_PREFS.mode,
  };
}

export const serializePeopleWorkPrefs = (p: PeopleWorkPrefs): string => encodeURIComponent(JSON.stringify(p));

/** Ngày mốc hợp lệ hoặc hôm nay. */
export const cleanPeopleWorkAnchor = (raw: unknown, today: Ymd): Ymd => (isYmd(raw) ? raw : today);
