// Lọc danh sách Epic / việc trên trang dự án (Kế hoạch → Danh sách), nhớ trên URL: nguồn (Tất cả · Người tạo · PO đề xuất · Chờ duyệt),
// PIC (người làm, gồm "Chưa gán") và Người phụ trách (gồm "Chưa chọn"). Việc / Epic đã bỏ (plan_state da-bo) tách ra mục "Đã bỏ" cuối
// danh sách — riêng việc người tạo / việc đang làm trong Epic đã bỏ vẫn chạy nên vẫn hiện ở danh sách thường (stillRunsUnderDroppedEpic).
// THUẦN — có test (plan-list-filter.test.ts).

import type { PlanItemState } from "@/lib/projects/plan-item";

export const PLAN_ORIGIN_FILTERS = ["all", "nguoi", "po", "cho-duyet"] as const;
export type PlanOriginFilter = (typeof PLAN_ORIGIN_FILTERS)[number];

export const PLAN_ORIGIN_LABEL: Record<PlanOriginFilter, string> = {
  all: "Tất cả",
  nguoi: "Người tạo",
  po: "PO đề xuất",
  "cho-duyet": "Chờ duyệt",
};

/** Khoá trên URL. */
export const PLAN_FILTER_PARAMS = { origin: "loc", pic: "pic", manager: "pt" } as const;
/** "Chưa gán" (PIC) / "Chưa chọn" (Người phụ trách) — như Backlog (NO_ASSIGNEE). */
export const NO_PERSON = "none";

export interface PlanListFilter {
  origin: PlanOriginFilter;
  /** Id người làm | NO_PERSON. Rỗng = không lọc. */
  pic: string[];
  /** Id người phụ trách | NO_PERSON. Rỗng = không lọc. */
  manager: string[];
}

export interface PlanListTask {
  id: string;
  planState: PlanItemState | null;
  assignee: { id: string } | null;
  manager?: { id: string } | null;
  /** Trạng thái việc (TODO | IN_PROGRESS | DONE …). */
  status?: string;
  /** Đã vào làm trong dây chuyền agent. */
  started?: boolean;
}

export interface PlanListGroup<T extends PlanListTask> {
  id: string;
  planState: PlanItemState | null;
  tasks: readonly T[];
}

type Params = Record<string, string | string[] | undefined>;

const first = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);
const list = (v: string | string[] | undefined): string[] =>
  [...new Set((first(v) ?? "").split(",").map((x) => x.trim()).filter(Boolean))].slice(0, 50);

export function parsePlanListFilter(params: Params): PlanListFilter {
  const origin = first(params[PLAN_FILTER_PARAMS.origin]);
  return {
    origin: (PLAN_ORIGIN_FILTERS as readonly string[]).includes(origin ?? "") ? (origin as PlanOriginFilter) : "all",
    pic: list(params[PLAN_FILTER_PARAMS.pic]),
    manager: list(params[PLAN_FILTER_PARAMS.manager]),
  };
}

/** Tham số URL của bộ lọc (chỉ lọc đang bật). */
export function planListQuery(f: PlanListFilter): Record<string, string> {
  return {
    ...(f.origin !== "all" && { [PLAN_FILTER_PARAMS.origin]: f.origin }),
    ...(f.pic.length > 0 && { [PLAN_FILTER_PARAMS.pic]: f.pic.join(",") }),
    ...(f.manager.length > 0 && { [PLAN_FILTER_PARAMS.manager]: f.manager.join(",") }),
  };
}

export function isPlanListFiltered(f: PlanListFilter): boolean {
  return f.origin !== "all" || f.pic.length > 0 || f.manager.length > 0;
}

function originMatches(origin: PlanOriginFilter, state: PlanItemState | null): boolean {
  switch (origin) {
    case "all":
      return true;
    case "nguoi":
      return state === null;
    case "po":
      return state !== null;
    case "cho-duyet":
      return state === "de-xuat";
  }
}

const personMatches = (selected: readonly string[], p: { id: string } | null | undefined): boolean =>
  selected.length === 0 || selected.includes(p ? p.id : NO_PERSON);

const peopleMatch = (f: PlanListFilter, t: PlanListTask): boolean => personMatches(f.pic, t.assignee) && personMatches(f.manager, t.manager);

type TaskOf<G extends PlanListGroup<PlanListTask>> = G["tasks"][number];

/**
 * Epic đã bỏ chỉ dừng việc PO đề xuất CHƯA làm bên trong. Việc người tạo (không qua duyệt) và việc đang làm / đã xong (đã vào dây chuyền
 * agent, hoặc đã rời TO DO) vẫn tiếp tục → vẫn hiện ở danh sách thường. Việc tự nó đã bỏ thì không.
 */
function stillRunsUnderDroppedEpic(t: PlanListTask): boolean {
  if (t.planState === "da-bo") return false;
  return t.planState === null || t.started === true || (t.status !== undefined && t.status !== "TODO");
}

/** Epic đã bỏ: số việc bên trong không chạy (PO đề xuất chưa làm / đã bỏ) và số việc vẫn chạy — cho dòng Epic ở mục "Đã bỏ". */
export function droppedEpicCounts(g: PlanListGroup<PlanListTask>): { stopped: number; running: number } {
  const running = g.tasks.filter(stillRunsUnderDroppedEpic).length;
  return { stopped: g.tasks.length - running, running };
}

export interface FilteredPlan<G extends PlanListGroup<PlanListTask>> {
  /** Epic còn hiện (chính nó khớp, hoặc có việc con khớp) + việc con khớp — theo thứ tự cũ. Epic đã bỏ: chỉ hiện khi còn việc con vẫn chạy khớp lọc. */
  groups: (G & { tasks: TaskOf<G>[] })[];
  /** Mục "Đã bỏ": Epic đã bỏ + việc đã bỏ trong Epic còn lại. Lọc "Người tạo" → rỗng. */
  dropped: { epics: G[]; tasks: TaskOf<G>[] };
}

/**
 * Áp bộ lọc. Việc khớp = nguồn khớp + PIC khớp + Người phụ trách khớp. Epic còn hiện nếu chính nó khớp (nguồn khớp, không lọc người —
 * Epic không có PIC) hoặc có việc con khớp. Epic đã bỏ nằm ở mục "Đã bỏ"; việc con vẫn chạy của nó (stillRunsUnderDroppedEpic) vẫn hiện ở
 * danh sách thường dưới chính Epic đó.
 */
export function filterPlanGroups<G extends PlanListGroup<PlanListTask>>(groups: readonly G[], f: PlanListFilter): FilteredPlan<G> {
  const peopleOff = f.pic.length === 0 && f.manager.length === 0;
  const showDropped = f.origin !== "nguoi";
  const kept = groups.filter((g) => g.planState !== "da-bo");
  const out = groups.flatMap((g) => {
    const droppedEpic = g.planState === "da-bo";
    const tasks: TaskOf<G>[] = g.tasks.filter(
      (t) => t.planState !== "da-bo" && (!droppedEpic || stillRunsUnderDroppedEpic(t)) && originMatches(f.origin, t.planState) && peopleMatch(f, t),
    );
    const self = !droppedEpic && peopleOff && originMatches(f.origin, g.planState);
    return self || tasks.length > 0 ? [{ ...g, tasks }] : [];
  });
  return {
    groups: out,
    dropped: showDropped
      ? {
          epics: groups.filter((g) => g.planState === "da-bo"),
          tasks: kept.flatMap((g): TaskOf<G>[] => g.tasks.filter((t) => t.planState === "da-bo" && peopleMatch(f, t))),
        }
      : { epics: [], tasks: [] },
  };
}

/** Số Epic + việc PO đề xuất đang chờ duyệt / cần sửa / đã bỏ (việc trong Epic đã bỏ không tính riêng). */
export function planReviewCounts<T extends PlanListTask>(
  groups: readonly PlanListGroup<T>[],
): { pending: number; needsChanges: number; dropped: number } {
  const states = groups.flatMap((g) => (g.planState === "da-bo" ? [g.planState] : [g.planState, ...g.tasks.map((t) => t.planState)]));
  const count = (s: PlanItemState) => states.filter((x) => x === s).length;
  return { pending: count("de-xuat"), needsChanges: count("can-sua"), dropped: count("da-bo") };
}
