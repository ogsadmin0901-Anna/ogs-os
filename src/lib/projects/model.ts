// Dự án trong space — luật THUẦN (không db, không zod), dùng chung server action + giao diện + script chuyển dữ liệu.
// Test: src/lib/projects/model.test.ts (npx tsx --test src/lib/projects/model.test.ts). Kiểu: src/lib/projects/types.ts.

import { WORK_ITEM_TITLE_MAX } from "@/lib/work-item-title";
import type { Ymd } from "@/lib/calendar-time";
import type { ProjectTargetInput } from "@/lib/projects/types";
import { toCheckInStatus, type ProjectStatus } from "@/lib/projects/check-in";

// ---------- Tên Epic nhóm ↔ tên hiển thị trong dự án ----------
// Epic tạo trong dự án mang đúng tên người dùng gõ (không đuôi). Epic chuyển từ Truyền thông (prisma/migrate-marketing-to-
// projects.ts) có dạng "<giai đoạn> – <tên chiến dịch>" → groupLabel bỏ đuôi đó khi hiện trong dự án, đổi tên dự án thì
// renamedEpicTitle đổi đuôi theo.

/** Ngăn cách giữa tên nhóm và tên dự án trong tiêu đề Epic: "Trước sự kiện – Giải Arena Open 2026". */
export const GROUP_TITLE_SEPARATOR = " – ";
/** Người dùng đổi tên epic ở Backlog có thể gõ gạch khác — vẫn nhận ra đuôi tên dự án. */
const SEPARATORS = [GROUP_TITLE_SEPARATOR, " — ", " - "] as const;
const ELLIPSIS = "…";
/** Đuôi tên dự án bị cắt ngắn hơn chừng này ký tự thì bỏ hẳn (chỉ giữ tên nhóm). */
const MIN_SUFFIX_CHARS = 8;

const clean = (value: string): string => value.trim().replace(/\s+/g, " ");

/**
 * Tiêu đề Epic của 1 nhóm việc: "<nhóm> – <tên dự án>" (gọn khoảng trắng). Quá WORK_ITEM_TITLE_MAX ký tự → cắt bớt tên
 * dự án (kết thúc "…"); tên nhóm quá dài → chỉ giữ tên nhóm (cắt ở giới hạn). Thiếu tên nhóm → tên dự án.
 */
export function projectEpicTitle(groupName: string, projectName: string, max: number = WORK_ITEM_TITLE_MAX): string {
  const group = clean(groupName);
  const project = clean(projectName);
  if (!group) return project.slice(0, max).trimEnd();
  if (!project) return group.slice(0, max).trimEnd();
  const full = `${group}${GROUP_TITLE_SEPARATOR}${project}`;
  if (full.length <= max) return full;
  const room = max - group.length - GROUP_TITLE_SEPARATOR.length - ELLIPSIS.length;
  if (room < MIN_SUFFIX_CHARS) return group.slice(0, max).trimEnd();
  return `${group}${GROUP_TITLE_SEPARATOR}${project.slice(0, room).trimEnd()}${ELLIPSIS}`;
}

/**
 * Tên nhóm hiển thị trong dự án: tiêu đề Epic bỏ đuôi " – <tên dự án>" (cả đuôi đã bị cắt "…" của projectEpicTitle).
 * Không có đuôi đó (epic có sẵn được gắn vào, hoặc đã đổi tên) → giữ nguyên tiêu đề.
 */
export function groupLabel(epicTitle: string, projectName: string): string {
  const title = clean(epicTitle);
  const project = clean(projectName);
  if (!project) return title;
  for (const sep of SEPARATORS) {
    const suffix = `${sep}${project}`;
    if (title.length > suffix.length && title.endsWith(suffix)) return title.slice(0, -suffix.length).trim();
    const at = title.lastIndexOf(sep);
    if (at <= 0) continue;
    const tail = title.slice(at + sep.length);
    if (tail.endsWith(ELLIPSIS) && tail.length > ELLIPSIS.length && project.startsWith(tail.slice(0, -ELLIPSIS.length).trimEnd())) {
      return title.slice(0, at).trim();
    }
  }
  return title;
}

/**
 * Đổi tên dự án → tiêu đề mới của 1 Epic nhóm: còn đuôi tên cũ → thay bằng tên mới; không có đuôi (epic đặt tên riêng) →
 * null (giữ nguyên). Tên không đổi → null.
 */
export function renamedEpicTitle(epicTitle: string, oldProjectName: string, newProjectName: string): string | null {
  if (clean(oldProjectName) === clean(newProjectName)) return null;
  const label = groupLabel(epicTitle, oldProjectName);
  if (label === clean(epicTitle)) return null;
  // Chỉ đổi epic mang đúng đuôi " – <tên dự án>" (epic chuyển từ Truyền thông) — "Truyền thông - Arena Open" là tên người dùng tự
  // đặt, không phải đuôi do hệ thống ghép → giữ nguyên.
  if (!clean(epicTitle).slice(label.length).trimStart().startsWith(GROUP_TITLE_SEPARATOR.trim())) return null;
  const next = projectEpicTitle(label, newProjectName);
  return next === clean(epicTitle) ? null : next;
}

// ---------- Tiến độ / chỉ tiêu ----------

/** % việc xong (số nguyên 0–100). Chưa có việc → 0. */
export function progressPct(done: number, total: number): number {
  if (!Number.isFinite(done) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((done / total) * 100)));
}

/** % đạt chỉ tiêu (số nguyên, có thể > 100 khi vượt). Chưa nhập số thực tế, hoặc chỉ tiêu ≤ 0 → null. */
export function targetPct(actual: number | null, target: number): number | null {
  if (actual === null || !Number.isFinite(actual) || !Number.isFinite(target) || target <= 0) return null;
  return Math.max(0, Math.round((actual / target) * 100));
}

// ---------- Loại việc trong epic ----------

/** Tên ngắn của loại việc trong danh sách dự án: "Story" → "US" (cách team gọi), còn lại giữ tên ("Task", "Bug"). */
export function taskTypeLabel(typeName: string | null | undefined): string {
  if (!typeName) return "Việc";
  return typeName.toLowerCase() === "story" ? "US" : typeName;
}

/** Đếm việc theo loại cho đầu epic ("9 US · 3 Task"): US trước, rồi nhiều → ít, cùng số theo tên. */
export function countByType(tasks: readonly { type: { name: string } | null }[]): { label: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const t of tasks) {
    const label = taskTypeLabel(t.type?.name);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => (a.label === "US" ? -1 : b.label === "US" ? 1 : b.count - a.count || a.label.localeCompare(b.label, "vi")));
}

// ---------- Danh sách dự án theo sản phẩm ----------

interface SortableProject {
  name: string;
  startDate: Ymd | null;
  endDate: Ymd | null;
  /** OGS-274: số việc quá hạn / việc PO đề xuất chờ duyệt / cần sửa — có thì dự án lên đầu nhóm. Vắng = 0. */
  taskOverdue?: number;
  planPending?: number;
  planNeedsChanges?: number;
}

/** Dự án đã kết thúc = có ngày kết thúc trước hôm nay (để sắp xếp — trạng thái check-in EXC-1401 không dùng để sắp). */
export function isProjectEnded(project: Pick<SortableProject, "endDate">, today: Ymd): boolean {
  return project.endDate !== null && project.endDate < today;
}

/** Số việc / nhóm việc Agent PO đề xuất đang chờ duyệt hoặc cần sửa (cờ "Chờ duyệt" trên thẻ dự án — OGS-274). */
export function projectReviewCount(p: Pick<SortableProject, "planPending" | "planNeedsChanges">): number {
  return (p.planPending ?? 0) + (p.planNeedsChanges ?? 0);
}

/** Mức cần xử lý (OGS-274): 0 = có việc trễ, 1 = có việc chờ duyệt, 2 = còn lại. */
export function projectAttentionRank(p: Pick<SortableProject, "taskOverdue" | "planPending" | "planNeedsChanges">): 0 | 1 | 2 {
  if ((p.taskOverdue ?? 0) > 0) return 0;
  return projectReviewCount(p) > 0 ? 1 : 2;
}

/**
 * Thứ tự trong 1 nhóm: dự án có việc trễ trước, rồi dự án có việc chờ duyệt (OGS-274); trong mỗi mức như cũ — dự án chưa kết thúc
 * trước (bắt đầu sớm trước, chưa có ngày cuối), rồi dự án đã kết thúc (kết thúc gần nhất trước); cùng ngày theo tên.
 */
export function compareProjects(a: SortableProject, b: SortableProject, today: Ymd): number {
  const rank = projectAttentionRank(a) - projectAttentionRank(b);
  if (rank !== 0) return rank;
  const endedA = isProjectEnded(a, today);
  const endedB = isProjectEnded(b, today);
  if (endedA !== endedB) return endedA ? 1 : -1;
  const ka = endedA ? a.endDate : a.startDate;
  const kb = endedA ? b.endDate : b.startDate;
  if (ka !== kb) {
    if (ka === null) return 1;
    if (kb === null) return -1;
    return endedA ? (ka < kb ? 1 : -1) : ka < kb ? -1 : 1;
  }
  return a.name.localeCompare(b.name, "vi");
}

/** Dấu ngăn giữa tên khách và phần còn lại của tên dự án ("Adiva – Livestream", "Adiva: …", "Adiva | …"). */
const CUSTOMER_PREFIX_SEP = /^\s*(?:[–—\-:|/·]+\s*|\s+)/u;
const fold = (value: string): string => clean(value).normalize("NFC").toLocaleLowerCase("vi");

/**
 * Tên dự án hiện trong nhóm theo khách (OGS-274): bỏ phần tên khách ở đầu tên ("Adiva – Livestream T12" → "Livestream T12"), không
 * phân biệt hoa thường. Tên trùng đúng tên khách, không bắt đầu bằng tên khách, hoặc tên khách chỉ là đầu của 1 từ dài hơn ("Adivas…")
 * → giữ tên gốc. Chỉ đổi cách hiện, không đổi dữ liệu.
 */
export function nameWithoutCustomer(projectName: string, customerName: string | null | undefined): string {
  const name = clean(projectName);
  const customer = customerName ? clean(customerName) : "";
  if (!customer || fold(name) === fold(customer)) return projectName;
  const head = name.slice(0, customer.length);
  if (fold(head) !== fold(customer)) return projectName;
  const rest = name.slice(customer.length);
  const sep = CUSTOMER_PREFIX_SEP.exec(rest);
  if (!sep) return projectName;
  const shown = rest.slice(sep[0].length).trim();
  return shown ? shown : projectName;
}

export interface ProjectProductGroup<T> {
  /** null = dự án chưa gắn sản phẩm (nhóm cuối). */
  product: { id: string; name: string } | null;
  items: T[];
}

/**
 * Gom dự án theo sản phẩm (owner 2026-11-05: "list ở ngoài phải phân theo sản phẩm") — tên sản phẩm A→Z, "chưa gắn sản phẩm"
 * cuối; trong nhóm theo compareProjects (chưa kết thúc trước). Không sửa mảng gốc.
 */
export function groupProjectsByProduct<T extends SortableProject & { product: { id: string; name: string } | null }>(
  projects: readonly T[],
  today: Ymd,
): ProjectProductGroup<T>[] {
  const byKey = new Map<string, ProjectProductGroup<T>>();
  for (const project of projects) {
    const key = project.product?.id ?? "";
    const group = byKey.get(key) ?? { product: project.product, items: [] };
    byKey.set(key, { ...group, items: [...group.items, project] });
  }
  return [...byKey.values()]
    .map((g) => ({ ...g, items: [...g.items].sort((a, b) => compareProjects(a, b, today)) }))
    .sort((a, b) => (a.product === null ? 1 : b.product === null ? -1 : a.product.name.localeCompare(b.product.name, "vi")));
}

// ---------- Nhóm việc: đổi thứ tự ----------

/** Đổi chỗ `id` với nhóm ngay trên / dưới. Không có `id` hoặc đã ở đầu / cuối → null (không đổi gì). Không sửa mảng gốc. */
export function moveInOrder(ids: readonly string[], id: string, direction: "up" | "down"): string[] | null {
  const from = ids.indexOf(id);
  const to = direction === "up" ? from - 1 : from + 1;
  if (from < 0 || to < 0 || to >= ids.length) return null;
  const next = [...ids];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

// ---------- Chỉ tiêu: thay cả bộ ----------

export interface TargetRowDraft {
  name: string;
  unit: string;
  target: number;
  sortOrder: number;
  /** Chỉ có khi người sửa chọn trạng thái (EXC-1828) — không có = giữ trạng thái đang có (Agent lên plan không gửi). */
  status?: ProjectStatus;
}

export interface TargetChanges {
  creates: TargetRowDraft[];
  updates: (TargetRowDraft & { id: string })[];
  deleteIds: string[];
  /** id gửi lên không thuộc dự án (dòng đã bị xoá ở tab khác…) → báo lỗi, không tạo mới thay. */
  unknownIds: string[];
}

/** So bộ chỉ tiêu gửi lên với các id đang có: có id = sửa (giữ số thực tế), không id = thêm, id cũ không gửi = xoá. */
/**
 * `baseIds` = các chỉ tiêu hộp "Sửa chỉ tiêu" đã nạp lúc mở: chỉ xoá dòng người sửa đã THẤY rồi bỏ đi — chỉ tiêu người khác
 * vừa thêm trong lúc đó (không có trong baseIds) được giữ. Không truyền = xoá mọi dòng không gửi lên.
 */
export function diffTargets(existingIds: readonly string[], inputs: readonly ProjectTargetInput[], baseIds?: readonly string[]): TargetChanges {
  const existing = new Set(existingIds);
  const seen = baseIds ? new Set(baseIds) : null;
  const rows = inputs.map((t, sortOrder) => {
    const status = toCheckInStatus(t.status);
    const draft: TargetRowDraft = { name: clean(t.name), unit: clean(t.unit), target: t.target, sortOrder, ...(status ? { status } : {}) };
    return { id: t.id, draft };
  });
  const kept = new Set(rows.flatMap((r) => (r.id && existing.has(r.id) ? [r.id] : [])));
  return {
    creates: rows.filter((r) => !r.id).map((r) => r.draft),
    updates: rows.flatMap(({ id, draft }) => (id && existing.has(id) ? [{ id, ...draft }] : [])),
    deleteIds: existingIds.filter((id) => !kept.has(id) && (seen === null || seen.has(id))),
    unknownIds: rows.flatMap((r) => (r.id && !existing.has(r.id) ? [r.id] : [])),
  };
}

// ---------- Quyền theo chủ (cờ UI) ----------

export interface OwnedEditFlags {
  /** "Sửa việc của người khác" trong space. */
  canEdit: boolean;
  /** "Sửa việc của mình" trong space. */
  canEditOwn: boolean;
}

/** Sửa được đối tượng: quyền sửa của người khác, hoặc quyền "của mình" VÀ `me` là 1 trong các chủ (null bỏ qua). */
export function canEditOwned(flags: OwnedEditFlags, me: string, owners: readonly (string | null | undefined)[]): boolean {
  return flags.canEdit || (flags.canEditOwn && owners.some((id) => id != null && id === me));
}

// ---------- Loại việc chọn được khi thêm việc ----------

/** "Subtask" là việc con mặc định của mọi loại, Epic là nhóm — không phải loại việc để chọn (khớp EPIC_TYPE_NAME). */
export const NON_TASK_TYPE_NAMES: readonly string[] = ["Epic", "Subtask"];

/** Loại mặc định khi thêm việc: "Task" nếu có, không thì loại đầu tiên (đã bỏ Epic / Subtask); không có → null. */
export function defaultTaskTypeId(types: readonly { id: string; name: string }[]): string | null {
  const pickable = types.filter((t) => !NON_TASK_TYPE_NAMES.includes(t.name));
  return (pickable.find((t) => t.name === "Task") ?? pickable[0])?.id ?? null;
}
