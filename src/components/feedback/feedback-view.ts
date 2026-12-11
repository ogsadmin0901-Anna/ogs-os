import type { FeedbackItem, FeedbackStatus } from "@/actions/feedback";
import { FEEDBACK_SCALE_DEFAULTS } from "@/lib/feedback-scales";
import { feedbackTargetsText, groupFeedbackByTargets, type FeedbackTargetRef } from "@/lib/feedback-targets";
import type { Translate } from "@/i18n/translate";

export const KIND = (t: Translate): Record<string, { label: string; cls: string }> => ({
  US: { label: t("story"), cls: "border-blue-200 bg-blue-50 text-blue-700" },
  BUG: { label: t("bug"), cls: "border-red-200 bg-red-50 text-red-700" },
  IDEA: { label: t("idea"), cls: "border-amber-200 bg-amber-50 text-amber-700" },
});

/** Thứ tự trạng thái (không kèm nhãn). */
export const STATUS_VALUES: FeedbackStatus[] = ["NEW", "REVIEWING", "DISCOVERY", "APPROVED", "REJECTED"];

export const STATUS = (t: Translate): { value: FeedbackStatus; label: string; cls: string }[] => ([
  { value: "NEW", label: t("new"), cls: "bg-slate-100 text-slate-600" },
  { value: "REVIEWING", label: t("inReview"), cls: "bg-blue-50 text-blue-700" },
  { value: "DISCOVERY", label: t("discovery"), cls: "bg-violet-50 text-violet-700" },
  { value: "APPROVED", label: t("approved"), cls: "bg-emerald-50 text-emerald-700" },
  { value: "REJECTED", label: t("rejected"), cls: "bg-red-50 text-red-600" },
]);

export const SCORE_FIELDS = (t: Translate) => ([
  { field: "reach", label: t("reach") },
  { field: "impact", label: t("impact") },
  { field: "effort", label: t("effort") },
] as const);
export type ScoreField = ReturnType<typeof SCORE_FIELDS>[number]["field"];

// ── Cột (thứ tự + nhãn giống view "Intake Feedbacks/ Insight" của Jira) ──────────────

export type ColumnKey =
  | "title" | "kind" | "product" | "project" | "target" | "theme" | "epic" | "insights" | "comments" | ScoreField
  | "score" | "status" | "sprint" | "assignee" | "reporter" | "created";

export type FieldType = "text" | "select" | "count" | "rating" | "formula" | "status" | "date" | "people";

export const FIELD_TYPE_LABEL = (t: Translate): Record<FieldType, string> => ({
  text: t("textField"),
  select: t("selectField"),
  count: t("countField"),
  rating: t("ratingField"),
  formula: t("formulaField"),
  status: t("statusField"),
  date: t("dateField"),
  people: t("peopleField"),
});

export interface ColumnDef {
  key: ColumnKey;
  label: string;
  type: FieldType;
  sortable: boolean;
  filterable: boolean;
  hideable: boolean;
  center?: boolean;
  /** Mô tả mặc định trong Field settings (ghi đè được, lưu ở feedback_field_setting). */
  description: string;
}

export const COLUMNS = (t: Translate): ColumnDef[] => ([
  { key: "title", label: t("summary"), type: "text", sortable: true, filterable: false, hideable: false, description: t("tieuDeFeedbackDoNguoi") },
  { key: "kind", label: t("type"), type: "select", sortable: true, filterable: true, hideable: true, description: t("loaiFeedbackStoryTinhNang") },
  { key: "product", label: t("product"), type: "select", sortable: true, filterable: true, hideable: true, description: t("sanPhamPhanHeMa") },
  { key: "project", label: t("duAn"), type: "select", sortable: true, filterable: false, hideable: true, description: t("duAnCungSpaceMa") },
  {
    key: "target", label: t("chiTieu"), type: "select", sortable: false, filterable: false, hideable: true,
    description: t("chiTieuCuaDuAn"),
  },
  { key: "theme", label: t("theme"), type: "select", sortable: true, filterable: true, hideable: true, description: t("nhomChuDeDeGom") },
  { key: "epic", label: t("epic"), type: "select", sortable: true, filterable: true, hideable: true, description: t("epicCuaSpacePhatTrien") },
  { key: "insights", label: t("insights"), type: "count", sortable: true, filterable: true, hideable: true, center: true, description: t("soInsightBangChungDu") },
  { key: "comments", label: t("comments"), type: "count", sortable: true, filterable: true, hideable: true, center: true, description: t("soBinhLuanThaoLuan") },
  {
    key: "reach", label: t("reach"), type: "rating", sortable: true, filterable: true, hideable: true, center: true,
    description: FEEDBACK_SCALE_DEFAULTS.reach,
  },
  {
    key: "impact", label: t("impact"), type: "rating", sortable: true, filterable: true, hideable: true, center: true,
    description: FEEDBACK_SCALE_DEFAULTS.impact,
  },
  {
    key: "effort", label: t("effort"), type: "rating", sortable: true, filterable: true, hideable: true, center: true,
    description: FEEDBACK_SCALE_DEFAULTS.effort,
  },
  { key: "score", label: t("score"), type: "formula", sortable: true, filterable: true, hideable: true, center: true, description: t("reachImpactEffortDiemCang") },
  {
    key: "status", label: t("status"), type: "status", sortable: true, filterable: true, hideable: true,
    description: t("newMoiGuiChuaAi"),
  },
  { key: "sprint", label: t("sprint"), type: "select", sortable: true, filterable: true, hideable: true, description: t("sprintDuKienLamSprint") },
  { key: "assignee", label: t("assignee"), type: "people", sortable: true, filterable: true, hideable: true, description: t("nguoiPhuTrachPICXu") },
  { key: "reporter", label: t("reporter"), type: "people", sortable: true, filterable: true, hideable: true, description: t("nguoiGuiFeedback") },
  { key: "created", label: t("created"), type: "date", sortable: true, filterable: true, hideable: true, description: t("thoiDiemFeedbackDuocGui") },
]);

export const columnDef = (t: Translate, key: ColumnKey) => COLUMNS(t).find((c) => c.key === key)!;

/** Cột chỉ có ở tab Discovery của dự án (chỉ tiêu là của từng dự án — EXC-2088, PO chốt Q3). */
const PROJECT_ONLY_COLUMNS: ReadonlySet<ColumnKey> = new Set<ColumnKey>(["target"]);

/** Cột của bảng: bảng chung của space bỏ cột "Chỉ tiêu". */
export function boardColumns(t: Translate, inProject: boolean): ColumnDef[] {
  return inProject ? COLUMNS(t) : COLUMNS(t).filter((c) => !PROJECT_ONLY_COLUMNS.has(c.key));
}

// Cột reach/impact/effort NOT NULL DEFAULT 3 → feedback NEW chưa ai chấm coi như chưa chấm (0). Agent PO chấm KHÔNG đổi trạng thái
// (mục vẫn NEW) → có scoredAt là đã chấm thật.
function unscored(f: FeedbackItem) {
  return f.status === "NEW" && !f.scoredAt;
}

export function dotValue(f: FeedbackItem, field: ScoreField) {
  return unscored(f) ? 0 : f[field];
}

export function score(f: FeedbackItem) {
  if (unscored(f) || !f.effort) return 0;
  return Math.round(((f.reach * f.impact) / f.effort) * 10) / 10;
}


// ── Sort ──────────────────────────────────────────────────────────────────────

export type SortKey = ColumnKey;
export type Sort = { key: SortKey; dir: "asc" | "desc" };

function sortValue(t: Translate, it: FeedbackItem, key: SortKey): string | number | null {
  switch (key) {
    case "title":
      return it.title;
    case "kind":
      return KIND(t)[it.feedbackType]?.label ?? it.feedbackType;
    case "product":
      return it.product?.name ?? null;
    case "project":
      return it.project?.name ?? null;
    case "target":
      return feedbackTargetsText(it.targets) || null;
    case "theme":
      return it.category;
    case "epic":
      return it.epic?.title ?? null;
    case "insights":
      return it._count.insights;
    case "comments":
      return it._count.comments;
    case "reach":
    case "impact":
    case "effort":
      return dotValue(it, key);
    case "score":
      return score(it);
    case "status":
      return STATUS(t).findIndex((s) => s.value === it.status);
    case "sprint":
      return it.sprint?.name ?? null;
    case "assignee":
      return it.assignee?.name ?? null;
    case "reporter":
      return it.createdBy.name ?? null;
    case "created":
      return new Date(it.createdAt).getTime();
  }
}

export function applySort(t: Translate, items: FeedbackItem[], { key, dir }: Sort) {
  const sign = dir === "asc" ? 1 : -1;
  return [...items].sort((a, b) => {
    const va = sortValue(t, a, key);
    const vb = sortValue(t, b, key);
    if (va == null && vb == null) return 0;
    if (va == null) return 1; // trống luôn xếp cuối
    if (vb == null) return -1;
    const cmp = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb), "vi");
    return cmp * sign || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
}

// ── Filter ────────────────────────────────────────────────────────────────────

export const NONE = "__none__"; // giá trị lọc "trống" (Unassigned / No product / No theme / No sprint)

export interface Filters {
  q: string;
  kinds: string[];
  statuses: string[];
  products: string[];
  themes: string[];
  epics: string[];
  /** "has" | "none" */
  insights: string[];
  comments: string[];
  /** Gửi trong N ngày gần đây. */
  createdWithin: number | null;
  sprints: string[];
  assignees: string[];
  reporters: string[];
  reach: number[];
  impact: number[];
  effort: number[];
  scoreMin: number | null;
}

export const EMPTY_FILTERS: Filters = {
  q: "",
  kinds: [],
  statuses: [],
  products: [],
  themes: [],
  epics: [],
  insights: [],
  comments: [],
  createdWithin: null,
  sprints: [],
  assignees: [],
  reporters: [],
  reach: [],
  impact: [],
  effort: [],
  scoreMin: null,
};

/** Cột → nhóm lọc tương ứng (để hiện icon phễu trên tiêu đề cột). */
export function isColumnFiltered(f: Filters, key: ColumnKey) {
  switch (key) {
    case "kind": return f.kinds.length > 0;
    case "product": return f.products.length > 0;
    case "theme": return f.themes.length > 0;
    case "epic": return f.epics.length > 0;
    case "insights": return f.insights.length > 0;
    case "comments": return f.comments.length > 0;
    case "created": return f.createdWithin != null;
    case "reach":
    case "impact":
    case "effort": return f[key].length > 0;
    case "score": return f.scoreMin != null;
    case "status": return f.statuses.length > 0;
    case "sprint": return f.sprints.length > 0;
    case "assignee": return f.assignees.length > 0;
    case "reporter": return f.reporters.length > 0;
    default: return false;
  }
}

/** Số nhóm lọc đang bật (không tính ô tìm kiếm) — hiện trên nút Filter. */
export function activeFilterCount(f: Filters) {
  return (
    [f.kinds, f.statuses, f.products, f.themes, f.epics, f.insights, f.comments, f.sprints, f.assignees, f.reporters, f.reach, f.impact, f.effort].filter(
      (v) => v.length > 0,
    ).length + (f.scoreMin != null ? 1 : 0) + (f.createdWithin != null ? 1 : 0)
  );
}

export function normalize(value: string) {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/đ/gi, "d").toLowerCase().trim();
}

export function applyFilters(items: FeedbackItem[], f: Filters) {
  const needle = normalize(f.q);
  const has = (list: string[], v: string | null | undefined) => list.includes(v ?? NONE);
  return items.filter((it) => {
    if (needle && !normalize(`${it.title} ${it.description ?? ""}`).includes(needle)) return false;
    if (f.kinds.length && !f.kinds.includes(it.feedbackType)) return false;
    if (f.statuses.length && !f.statuses.includes(it.status)) return false;
    if (f.products.length && !has(f.products, it.product?.id)) return false;
    if (f.themes.length && !has(f.themes, it.category)) return false;
    if (f.epics.length && !has(f.epics, it.epic?.id)) return false;
    if (f.insights.length && !f.insights.includes(it._count.insights > 0 ? "has" : "none")) return false;
    if (f.comments.length && !f.comments.includes(it._count.comments > 0 ? "has" : "none")) return false;
    if (f.createdWithin != null && Date.now() - new Date(it.createdAt).getTime() > f.createdWithin * 86_400_000) return false;
    if (f.sprints.length && !has(f.sprints, it.sprint?.id)) return false;
    if (f.assignees.length && !has(f.assignees, it.assignee?.id)) return false;
    if (f.reporters.length && !f.reporters.includes(it.createdBy.id)) return false;
    for (const field of ["reach", "impact", "effort"] as const) {
      if (f[field].length && !f[field].includes(dotValue(it, field))) return false;
    }
    if (f.scoreMin != null && score(it) < f.scoreMin) return false;
    return true;
  });
}

// ── Group by ──────────────────────────────────────────────────────────────────

export type GroupKey = "none" | "theme" | "status" | "kind" | "epic" | "sprint" | "assignee" | "target";

export const GROUP_OPTIONS = (t: Translate): { key: GroupKey; label: string }[] => ([
  { key: "none", label: t("none") },
  { key: "theme", label: t("theme") },
  { key: "status", label: t("status") },
  { key: "kind", label: t("type") },
  { key: "epic", label: t("epic") },
  { key: "sprint", label: t("sprint") },
  { key: "assignee", label: t("assignee") },
  { key: "target", label: t("chiTieu") },
]);

/** Lựa chọn Group by của bảng: "Chỉ tiêu" chỉ có ở tab Discovery của dự án (EXC-2088). */
export function groupOptions(t: Translate, inProject: boolean): { key: GroupKey; label: string }[] {
  return inProject ? GROUP_OPTIONS(t) : GROUP_OPTIONS(t).filter((o) => o.key !== "target");
}

export type Group = { key: string; label: string; items: FeedbackItem[] };

/** Nhãn nhóm "trống" của từng kiểu Group by — lấy từ bộ chữ (components.feedback.feedbackView). */
const EMPTY_LABEL = (t: Translate): Record<Exclude<GroupKey, "none">, string> => ({
  theme: t("noTheme"),
  status: "—",
  kind: "—",
  epic: t("noEpic"),
  sprint: t("noSprint"),
  assignee: t("unassigned"),
  target: t("chuaGanChiTieu"),
});

function groupOf(t: Translate, it: FeedbackItem, key: Exclude<GroupKey, "none">): { key: string; label: string } | null {
  switch (key) {
    case "theme": return it.category ? { key: it.category, label: it.category } : null;
    case "status": return { key: it.status, label: STATUS(t).find((s) => s.value === it.status)?.label ?? it.status };
    case "kind": return { key: it.feedbackType, label: KIND(t)[it.feedbackType]?.label ?? it.feedbackType };
    case "epic": return it.epic ? { key: it.epic.id, label: it.epic.title } : null;
    case "sprint": return it.sprint ? { key: it.sprint.id, label: it.sprint.name } : null;
    case "assignee": return it.assignee ? { key: it.assignee.id, label: it.assignee.name ?? "?" } : null;
    // 1 feedback có thể nằm nhiều nhóm → groupRows gom riêng (groupFeedbackByTargets).
    case "target": return it.targets[0] ? { key: it.targets[0].id, label: it.targets[0].name } : null;
  }
}

/**
 * Gom dòng (đã lọc + sắp xếp) theo nhóm; giữ thứ tự dòng trong mỗi nhóm, nhóm "trống" xếp cuối. "Chỉ tiêu": theo thứ tự chỉ tiêu của
 * dự án (`targetOrder`), 1 feedback gắn nhiều chỉ tiêu nằm ở mọi nhóm đó.
 */
export function groupRows(t: Translate, rows: FeedbackItem[], key: GroupKey, themeOrder: string[] = [], targetOrder: readonly FeedbackTargetRef[] = []): Group[] {
  if (key === "none") return [{ key: "all", label: "", items: rows }];
  if (key === "target") {
    // Nhóm "chưa gắn chỉ tiêu" của lib mang nhãn tiếng Việt cố định → thay bằng nhãn theo ngôn ngữ người dùng.
    return groupFeedbackByTargets(rows, targetOrder, NONE).map((g) => (g.key === NONE ? { ...g, label: EMPTY_LABEL(t).target } : g));
  }
  const map = new Map<string, Group>();
  for (const it of rows) {
    const g = groupOf(t, it, key) ?? { key: NONE, label: EMPTY_LABEL(t)[key] };
    const cur = map.get(g.key) ?? { ...g, items: [] };
    cur.items.push(it);
    map.set(g.key, cur);
  }
  const rank = (g: Group) => {
    if (g.key === NONE) return Number.MAX_SAFE_INTEGER;
    if (key === "status") return STATUS(t).findIndex((s) => s.value === g.key);
    if (key === "kind") return Object.keys(KIND(t)).indexOf(g.key);
    if (key === "theme") {
      const i = themeOrder.indexOf(g.key);
      return i === -1 ? themeOrder.length : i;
    }
    return 0;
  };
  return [...map.values()].sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label, "vi"));
}
