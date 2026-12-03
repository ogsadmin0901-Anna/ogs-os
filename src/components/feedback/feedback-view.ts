import type { FeedbackItem, FeedbackStatus } from "@/actions/feedback";
import { FEEDBACK_SCALE_DEFAULTS } from "@/lib/feedback-scales";
import { FEEDBACK_NO_TARGET_LABEL, FEEDBACK_TARGETS_LABEL, feedbackTargetsText, groupFeedbackByTargets, type FeedbackTargetRef } from "@/lib/feedback-targets";

export const KIND: Record<string, { label: string; cls: string }> = {
  US: { label: "Story", cls: "border-blue-200 bg-blue-50 text-blue-700" },
  BUG: { label: "Bug", cls: "border-red-200 bg-red-50 text-red-700" },
  IDEA: { label: "Idea", cls: "border-amber-200 bg-amber-50 text-amber-700" },
};

export const STATUS: { value: FeedbackStatus; label: string; cls: string }[] = [
  { value: "NEW", label: "New", cls: "bg-slate-100 text-slate-600" },
  { value: "REVIEWING", label: "In Review", cls: "bg-blue-50 text-blue-700" },
  { value: "DISCOVERY", label: "Discovery", cls: "bg-violet-50 text-violet-700" },
  { value: "APPROVED", label: "Approved", cls: "bg-emerald-50 text-emerald-700" },
  { value: "REJECTED", label: "Rejected", cls: "bg-red-50 text-red-600" },
];

export const SCORE_FIELDS = [
  { field: "reach", label: "Reach" },
  { field: "impact", label: "Impact" },
  { field: "effort", label: "Effort" },
] as const;
export type ScoreField = (typeof SCORE_FIELDS)[number]["field"];

// ── Cột (thứ tự + nhãn giống view "Intake Feedbacks/ Insight" của Jira) ──────────────

export type ColumnKey =
  | "title" | "kind" | "product" | "project" | "target" | "theme" | "epic" | "insights" | "comments" | ScoreField
  | "score" | "status" | "sprint" | "assignee" | "reporter" | "created";

export type FieldType = "text" | "select" | "count" | "rating" | "formula" | "status" | "date" | "people";

export const FIELD_TYPE_LABEL: Record<FieldType, string> = {
  text: "Text field",
  select: "Select field",
  count: "Count field",
  rating: "Rating field",
  formula: "Formula field",
  status: "Status field",
  date: "Date field",
  people: "People field",
};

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

export const COLUMNS: ColumnDef[] = [
  { key: "title", label: "Summary", type: "text", sortable: true, filterable: false, hideable: false, description: "Tiêu đề feedback do người dùng gửi." },
  { key: "kind", label: "Type", type: "select", sortable: true, filterable: true, hideable: true, description: "Loại feedback:\n• Story: tính năng / cải tiến cần làm\n• Bug: phần mềm lỗi, chạy sai\n• Idea: ý tưởng, góp ý chung" },
  { key: "product", label: "Product", type: "select", sortable: true, filterable: true, hideable: true, description: "Sản phẩm / phân hệ mà feedback nói tới." },
  { key: "project", label: "Dự án", type: "select", sortable: true, filterable: false, hideable: true, description: "Dự án (cùng space) mà feedback thuộc về — feedback hiện ở tab Discovery của trang dự án đó. Để trống = chưa gắn dự án." },
  {
    key: "target", label: FEEDBACK_TARGETS_LABEL, type: "select", sortable: false, filterable: false, hideable: true,
    description: "Chỉ tiêu của dự án mà feedback giúp đạt được (chọn được nhiều). Chỉ có ở tab Discovery của trang dự án.",
  },
  { key: "theme", label: "Theme", type: "select", sortable: true, filterable: true, hideable: true, description: "Nhóm chủ đề để gom feedback cùng loại (UX, Performance, Feature…)." },
  { key: "epic", label: "Epic", type: "select", sortable: true, filterable: true, hideable: true, description: "Epic của space phát triển mà feedback thuộc về. Khi Approved, work item tạo ra nằm dưới epic này." },
  { key: "insights", label: "Insights", type: "count", sortable: true, filterable: true, hideable: true, center: true, description: "Số insight (bằng chứng, dữ liệu) gắn với feedback." },
  { key: "comments", label: "Comments", type: "count", sortable: true, filterable: true, hideable: true, center: true, description: "Số bình luận thảo luận trên feedback." },
  {
    key: "reach", label: "Reach", type: "rating", sortable: true, filterable: true, hideable: true, center: true,
    description: FEEDBACK_SCALE_DEFAULTS.reach,
  },
  {
    key: "impact", label: "Impact", type: "rating", sortable: true, filterable: true, hideable: true, center: true,
    description: FEEDBACK_SCALE_DEFAULTS.impact,
  },
  {
    key: "effort", label: "Effort", type: "rating", sortable: true, filterable: true, hideable: true, center: true,
    description: FEEDBACK_SCALE_DEFAULTS.effort,
  },
  { key: "score", label: "Score", type: "formula", sortable: true, filterable: true, hideable: true, center: true, description: "Reach × Impact ÷ Effort — điểm càng cao càng nên làm trước." },
  {
    key: "status", label: "Status", type: "status", sortable: true, filterable: true, hideable: true,
    description: "• New: mới gửi, chưa ai xem\n• In Review: đang xem xét, chấm điểm\n• Discovery: cần tìm hiểu thêm — vẫn ở Feedback\n• Approved: duyệt làm — tự tạo work item trong Backlog\n• Rejected: không làm",
  },
  { key: "sprint", label: "Sprint", type: "select", sortable: true, filterable: true, hideable: true, description: "Sprint dự kiến làm (sprint chưa kết thúc của space). Khi Approved, work item vào thẳng sprint này; đổi sprint thì work item chuyển theo." },
  { key: "assignee", label: "Assignee", type: "people", sortable: true, filterable: true, hideable: true, description: "Người phụ trách (PIC) xử lý feedback." },
  { key: "reporter", label: "Reporter", type: "people", sortable: true, filterable: true, hideable: true, description: "Người gửi feedback." },
  { key: "created", label: "Created", type: "date", sortable: true, filterable: true, hideable: true, description: "Thời điểm feedback được gửi." },
];

export const columnDef = (key: ColumnKey) => COLUMNS.find((c) => c.key === key)!;

/** Cột chỉ có ở tab Discovery của dự án (chỉ tiêu là của từng dự án — EXC-2088, PO chốt Q3). */
const PROJECT_ONLY_COLUMNS: ReadonlySet<ColumnKey> = new Set<ColumnKey>(["target"]);

/** Cột của bảng: bảng chung của space bỏ cột "Chỉ tiêu". */
export function boardColumns(inProject: boolean): ColumnDef[] {
  return inProject ? COLUMNS : COLUMNS.filter((c) => !PROJECT_ONLY_COLUMNS.has(c.key));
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

function sortValue(it: FeedbackItem, key: SortKey): string | number | null {
  switch (key) {
    case "title":
      return it.title;
    case "kind":
      return KIND[it.feedbackType]?.label ?? it.feedbackType;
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
      return STATUS.findIndex((s) => s.value === it.status);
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

export function applySort(items: FeedbackItem[], { key, dir }: Sort) {
  const sign = dir === "asc" ? 1 : -1;
  return [...items].sort((a, b) => {
    const va = sortValue(a, key);
    const vb = sortValue(b, key);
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

export const GROUP_OPTIONS: { key: GroupKey; label: string }[] = [
  { key: "none", label: "None" },
  { key: "theme", label: "Theme" },
  { key: "status", label: "Status" },
  { key: "kind", label: "Type" },
  { key: "epic", label: "Epic" },
  { key: "sprint", label: "Sprint" },
  { key: "assignee", label: "Assignee" },
  { key: "target", label: FEEDBACK_TARGETS_LABEL },
];

/** Lựa chọn Group by của bảng: "Chỉ tiêu" chỉ có ở tab Discovery của dự án (EXC-2088). */
export function groupOptions(inProject: boolean): { key: GroupKey; label: string }[] {
  return inProject ? GROUP_OPTIONS : GROUP_OPTIONS.filter((o) => o.key !== "target");
}

export type Group = { key: string; label: string; items: FeedbackItem[] };

const EMPTY_LABEL: Record<Exclude<GroupKey, "none">, string> = {
  theme: "No theme",
  status: "—",
  kind: "—",
  epic: "No epic",
  sprint: "No sprint",
  assignee: "Unassigned",
  target: FEEDBACK_NO_TARGET_LABEL,
};

function groupOf(it: FeedbackItem, key: Exclude<GroupKey, "none">): { key: string; label: string } | null {
  switch (key) {
    case "theme": return it.category ? { key: it.category, label: it.category } : null;
    case "status": return { key: it.status, label: STATUS.find((s) => s.value === it.status)?.label ?? it.status };
    case "kind": return { key: it.feedbackType, label: KIND[it.feedbackType]?.label ?? it.feedbackType };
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
export function groupRows(rows: FeedbackItem[], key: GroupKey, themeOrder: string[] = [], targetOrder: readonly FeedbackTargetRef[] = []): Group[] {
  if (key === "none") return [{ key: "all", label: "", items: rows }];
  if (key === "target") return groupFeedbackByTargets(rows, targetOrder, NONE);
  const map = new Map<string, Group>();
  for (const it of rows) {
    const g = groupOf(it, key) ?? { key: NONE, label: EMPTY_LABEL[key] };
    const cur = map.get(g.key) ?? { ...g, items: [] };
    cur.items.push(it);
    map.set(g.key, cur);
  }
  const rank = (g: Group) => {
    if (g.key === NONE) return Number.MAX_SAFE_INTEGER;
    if (key === "status") return STATUS.findIndex((s) => s.value === g.key);
    if (key === "kind") return Object.keys(KIND).indexOf(g.key);
    if (key === "theme") {
      const i = themeOrder.indexOf(g.key);
      return i === -1 ? themeOrder.length : i;
    }
    return 0;
  };
  return [...map.values()].sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label, "vi"));
}
