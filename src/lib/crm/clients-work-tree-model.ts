// OGS-247 / OGS-277 — danh sách việc dùng chung của tab "Danh mục việc" (Mockup Phần 4) và tab "Vận hành thương mại" (Phần 5) của màn Khách hàng V6.3.
// THUẦN (server + trình duyệt + test) — test: clients-work-tree-model.test.ts. Lớp DB: clients-work-tree-server.ts.
//  - OGS-277: bỏ cây Nhãn → Dự án (OGS-210 / OGS-247), thay bằng danh sách phẳng xếp theo hạn (trễ hạn → hạn gần → không có hạn); Nhãn · Dự án
//    thành chữ mờ dưới tên. Việc con gom dưới việc chính. Mặc định ẩn việc Hoàn thành / Đã hủy (kể cả việc con) — công tắc showClosed.
//  - Nhãn của việc: nhãn của dự án (nếu dự án có nhãn của khách đang xem) → nhãn lưu ở việc. Mỗi việc đúng 1 chỗ (cùng bản ghi với Công việc).
//  - Lọc theo dòng (Tìm việc trong mã + tên, PIC, Trạng thái, Từ ngày / Đến ngày theo hạn): việc chính khớp → giữ đủ việc con; việc chính không
//    khớp nhưng có việc con khớp → vẫn hiện việc chính (làm mờ) và chỉ các việc con khớp. Lọc theo phạm vi (Nguồn tăng trưởng, Nhãn hàng): bỏ
//    cả việc (việc con theo nguồn của việc chính).
//  - Đếm "<n> việc" của tab nguồn = việc chính + việc con (không tính lọc).
//  - OGS-358: lọc Trạng thái (chọn ở tấm lọc hoặc ?status= từ Client 360) áp cả lên việc con của việc chính khớp.

import type { WorkWaiting } from "@/lib/work-waiting-model";
import { isClosedStatus, isWorkStatus, type WorkStatus } from "@/lib/work-item-status";
import { isGrowthSource, type GrowthSource, GROWTH_SOURCES } from "@/lib/crm/growth-source-model";
import { isYmd, type Ymd } from "@/lib/calendar-time";
import type { Priority } from "@prisma/client";

export interface TreePerson {
  id: string;
  name: string;
}

/**
 * OGS-306: thêm cho dòng việc dùng chung (src/lib/task-row) — ưu tiên, giờ hạn, loại việc, đã lưu trữ (riêng người xem), hiện Xoá. Không bắt
 * buộc (dữ liệu cũ / test thiếu → Trung bình, không giờ, chưa lưu trữ, không có Xoá).
 */
export interface TreeRowExtras {
  priority?: Priority;
  deadlineTime?: string | null;
  typeName?: string | null;
  archived?: boolean;
  canDelete?: boolean;
  /** OGS-312: số lần hệ thống tự dời Ngày làm — nhãn "dời N lần" khi ≥ 1. */
  rolloverCount?: number;
  /** OGS-311: "Đang chờ" (chỉ việc chính). Thiếu = không chờ. */
  waiting?: WorkWaiting | null;
}

export interface TreeSubtask extends TreeRowExtras {
  id: string;
  /** Mã việc con (vd OGS-202.1) — "" khi việc chính chưa có mã. */
  code: string;
  title: string;
  status: string;
  assignee: TreePerson | null;
  /** Hạn "YYYY-MM-DD" (ngày giờ VN) hoặc null. */
  due: Ymd | null;
}

export interface TreeTask extends TreeRowExtras {
  id: string;
  code: string;
  title: string;
  spaceId: string;
  status: string;
  assignee: TreePerson | null;
  due: Ymd | null;
  customerId: string | null;
  projectId: string | null;
  brandId: string | null;
  source: GrowthSource | null;
  subtasks: TreeSubtask[];
}

export interface TreeBrand {
  id: string;
  name: string;
  customerId: string;
  customerName: string;
}

export interface TreeProject {
  id: string;
  code: string | null;
  name: string;
  brandId: string | null;
}

export interface WorkTreeData {
  brands: TreeBrand[];
  projects: TreeProject[];
  tasks: TreeTask[];
  /** Đã chạm giới hạn đọc — cây có thể thiếu việc cũ. */
  truncated: boolean;
}

// ---------- Lọc ----------

export interface WorkTreeFilter {
  q: string;
  /** "" = mọi PIC; còn lại = id người. */
  pic: string;
  status: WorkStatus | "";
  /** Nguồn tăng trưởng (phạm vi): "" = mọi nguồn. */
  source: GrowthSource | "";
  /** Nhãn hàng (phạm vi, tab Vận hành thương mại): "" = mọi nhãn. */
  brandId: string;
  /** Khoảng hạn (tab Vận hành thương mại): "" = không chặn đầu / cuối. */
  from: Ymd | "";
  to: Ymd | "";
  /** Công tắc "Hiện việc đã xong / đã huỷ" (OGS-277) — tắt: ẩn việc Hoàn thành / Đã hủy, kể cả việc con. */
  showClosed: boolean;
  /** Công tắc "Hiện việc đã lưu trữ" (OGS-306) — tắt: ẩn việc / việc con người xem đã lưu trữ. */
  showArchived: boolean;
}

export const EMPTY_TREE_FILTER: WorkTreeFilter = { q: "", pic: "", status: "", source: "", brandId: "", from: "", to: "", showClosed: false, showArchived: false };

/** Đang ẩn việc đã xong / đã huỷ: công tắc tắt và ô Trạng thái không chọn hẳn Hoàn thành / Đã hủy. */
export const hidesClosed = (f: Pick<WorkTreeFilter, "showClosed" | "status">): boolean => !f.showClosed && !isClosedStatus(f.status);

/** 6 trạng thái ở ô lọc Trạng thái (Mockup: Cần làm, Đang làm, Chờ duyệt, Hoàn thành, Tạm hoãn, Đã hủy). */
export const TREE_STATUS_OPTIONS: readonly WorkStatus[] = ["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE", "BLOCKED", "CANCELLED"];

/** Ngày đầu / cuối tháng chứa `today` (mặc định Từ ngày / Đến ngày của tab Vận hành thương mại). */
export function monthRange(today: Ymd): { from: Ymd; to: Ymd } {
  const [y, m] = today.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, "0");
  return { from: `${y}-${mm}-01` as Ymd, to: `${y}-${mm}-${String(last).padStart(2, "0")}` as Ymd };
}

/** Bỏ dấu, chữ thường — ô Tìm việc. */
export function foldTreeText(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/đ/gi, "d").toLowerCase().replace(/\s+/g, " ").trim();
}

interface RowFacts {
  code: string;
  title: string;
  status: string;
  assignee: TreePerson | null;
  due: Ymd | null;
}

function rowMatches(row: RowFacts, f: WorkTreeFilter): boolean {
  const q = foldTreeText(f.q);
  if (q && !foldTreeText(`${row.code} ${row.title}`).includes(q)) return false;
  if (f.pic && row.assignee?.id !== f.pic) return false;
  if (f.status && row.status !== f.status) return false;
  if (f.from && (!row.due || row.due < f.from)) return false;
  if (f.to && (!row.due || row.due > f.to)) return false;
  return true;
}

const rowFiltered = (f: WorkTreeFilter) => !!(f.q.trim() || f.pic || f.status || f.from || f.to);

/** Lọc phạm vi + lọc dòng đang bật (Xóa lọc đưa về mặc định). */
export function isTreeFiltered(f: WorkTreeFilter, defaults: WorkTreeFilter = EMPTY_TREE_FILTER): boolean {
  return (Object.keys(f) as (keyof WorkTreeFilter)[]).some((k) => f[k] !== defaults[k]);
}

export interface ShownTask {
  task: TreeTask;
  /** Việc chính không khớp lọc, chỉ hiện vì có việc con khớp — làm mờ (55%). */
  dimmed: boolean;
}

/** Nhãn của việc: nhãn của dự án (nếu là nhãn đang xem) → nhãn lưu ở việc (nếu là nhãn đang xem) → null. */
export function taskBrandId(task: Pick<TreeTask, "projectId" | "brandId">, projectBrand: ReadonlyMap<string, string | null>, brandIds: ReadonlySet<string>): string | null {
  const fromProject = task.projectId ? projectBrand.get(task.projectId) : null;
  if (fromProject && brandIds.has(fromProject)) return fromProject;
  return task.brandId && brandIds.has(task.brandId) ? task.brandId : null;
}

/**
 * Áp bộ lọc lên việc. Đang ẩn việc đã xong / đã huỷ (hidesClosed): bỏ việc con đã xong / huỷ; việc chính đã xong / huỷ mà còn việc con đang
 * làm → hiện mờ kèm các việc con đó. `onlySourced` = tab Vận hành thương mại "Tất cả": chỉ việc đã gắn nguồn.
 * OGS-306: công tắc "Hiện việc đã lưu trữ" tắt → bỏ việc đã lưu trữ (cả việc con của nó) và việc con đã lưu trữ. */
export function filterTreeTasks(data: Pick<WorkTreeData, "brands" | "projects" | "tasks">, f: WorkTreeFilter, onlySourced = false): ShownTask[] {
  const brandIds = new Set(data.brands.map((b) => b.id));
  const projectBrand = new Map(data.projects.map((p) => [p.id, p.brandId]));
  const byRow = rowFiltered(f);
  const hideClosed = hidesClosed(f);
  const out: ShownTask[] = [];
  for (const task of data.tasks) {
    if (!f.showArchived && task.archived) continue;
    if (onlySourced && !task.source) continue;
    if (f.source && task.source !== f.source) continue;
    if (f.brandId && taskBrandId(task, projectBrand, brandIds) !== f.brandId) continue;
    const open =
      hideClosed || !f.showArchived
        ? task.subtasks.filter((s) => (!hideClosed || !isClosedStatus(s.status)) && (f.showArchived || !s.archived))
        : task.subtasks;
    if ((!hideClosed || !isClosedStatus(task.status)) && (!byRow || rowMatches(task, f))) {
      // OGS-358: lọc Trạng thái thì việc con của việc chính khớp cũng chỉ giữ đúng trạng thái đó (danh sách "chỉ còn việc Đang làm", số khớp
      // Tiến độ công việc của Client 360). Lọc khác (tìm, PIC, hạn) vẫn giữ đủ việc con như cũ.
      const kept = f.status ? open.filter((s) => s.status === f.status) : open;
      out.push({ task: kept === task.subtasks ? task : { ...task, subtasks: kept }, dimmed: false });
      continue;
    }
    const subtasks = byRow ? open.filter((s) => rowMatches(s, f)) : open;
    if (subtasks.length > 0) out.push({ task: { ...task, subtasks }, dimmed: true });
  }
  return out;
}

/**
 * OGS-358 — số việc khớp bộ lọc: việc chính khớp (không tính việc chính hiện mờ) + việc con đang hiện. Lọc Trạng thái → đúng số việc / việc
 * con ở trạng thái đó (cùng số với dòng trạng thái ở Tiến độ công việc của Client 360).
 */
export const countMatched = (shown: readonly ShownTask[]): number => shown.reduce((s, x) => s + (x.dimmed ? 0 : 1) + x.task.subtasks.length, 0);

/** Số việc (việc chính + việc con) của danh sách. */
export const countWork = (shown: readonly ShownTask[]): number => shown.reduce((s, x) => s + 1 + x.task.subtasks.length, 0);

/** Số việc theo từng nguồn + "all" (= tổng 7 nguồn) — số đếm trên thanh tab con của Vận hành thương mại (không tính lọc). */
export function countBySource(tasks: readonly Pick<TreeTask, "source" | "subtasks">[]): Record<GrowthSource | "all", number> {
  const out = Object.fromEntries([...GROWTH_SOURCES, "all"].map((k) => [k, 0])) as Record<GrowthSource | "all", number>;
  for (const t of tasks) {
    if (!t.source) continue;
    const n = 1 + t.subtasks.length;
    out[t.source] += n;
    out.all += n;
  }
  return out;
}

// ---------- Danh sách phẳng (OGS-277) ----------

export interface WorkListRow extends ShownTask {
  /** Nhãn của việc (theo nhãn của dự án → nhãn lưu ở việc) — chữ mờ dưới tên. */
  brand: TreeBrand | null;
  /** Dự án của việc (null = chưa có dự án). */
  project: TreeProject | null;
  /** Hạn đã qua mà việc chưa xong / chưa huỷ. */
  overdue: boolean;
}

/** Hạn đã qua (trước hôm nay) mà việc chưa Hoàn thành / Đã hủy → tô đỏ, xếp đầu. */
export function isOverdue(row: { due: Ymd | null; status: string }, today: Ymd): boolean {
  return !!row.due && row.due < today && !isClosedStatus(row.status);
}

/** Hạn dùng để xếp: việc chính hiện mờ (chỉ vì việc con khớp) → hạn sớm nhất của các việc con đang hiện. */
function sortDue(s: ShownTask): Ymd | null {
  if (!s.dimmed) return s.task.due;
  let min: Ymd | null = null;
  for (const sub of s.task.subtasks) if (sub.due && (!min || sub.due < min)) min = sub.due;
  return min;
}

/** Nhóm xếp: 0 trễ hạn · 1 có hạn · 2 không có hạn · 3 đã xong / đã huỷ (chỉ khi bật hiện). */
function sortRank(s: ShownTask, due: Ymd | null, today: Ymd): number {
  if (!s.dimmed && isClosedStatus(s.task.status)) return 3;
  if (!due) return 2;
  return due < today ? 0 : 1;
}

/**
 * Danh sách phẳng từ các việc đã lọc, xếp: trễ hạn (trễ lâu nhất trước) → hạn gần nhất → không có hạn → việc đã xong / đã huỷ. Cùng hạn → theo
 * mã việc. Mỗi dòng kèm Nhãn · Dự án để hiện chữ mờ dưới tên.
 */
export function buildWorkList(data: Pick<WorkTreeData, "brands" | "projects">, shown: readonly ShownTask[], today: Ymd): WorkListRow[] {
  const brandIds = new Set(data.brands.map((b) => b.id));
  const brandById = new Map(data.brands.map((b) => [b.id, b]));
  const projectById = new Map(data.projects.map((p) => [p.id, p]));
  const projectBrand = new Map(data.projects.map((p) => [p.id, p.brandId]));
  const keyed = shown.map((s) => {
    const due = sortDue(s);
    const brandId = taskBrandId(s.task, projectBrand, brandIds);
    const row: WorkListRow = {
      ...s,
      brand: brandId ? (brandById.get(brandId) ?? null) : null,
      project: s.task.projectId ? (projectById.get(s.task.projectId) ?? null) : null,
      overdue: !s.dimmed && isOverdue(s.task, today),
    };
    return { row, due, rank: sortRank(s, due, today) };
  });
  keyed.sort(
    (a, b) =>
      a.rank - b.rank ||
      (a.due ?? "").localeCompare(b.due ?? "") ||
      a.row.task.code.localeCompare(b.row.task.code, "vi", { numeric: true }) ||
      a.row.task.title.localeCompare(b.row.task.title, "vi"),
  );
  return keyed.map((k) => k.row);
}

/** Người ở ô lọc PIC: người làm việc chính + việc con (gộp, theo tên). */
export function treePeople(tasks: readonly TreeTask[]): TreePerson[] {
  const map = new Map<string, TreePerson>();
  for (const t of tasks) {
    if (t.assignee) map.set(t.assignee.id, t.assignee);
    for (const s of t.subtasks) if (s.assignee) map.set(s.assignee.id, s.assignee);
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "vi"));
}

/** Đọc bộ lọc từ dữ liệu lạ (giá trị sai bị bỏ). */
export function cleanTreeFilter(raw: Partial<Record<keyof WorkTreeFilter, unknown>>): WorkTreeFilter {
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  return {
    q: s(raw.q).slice(0, 100),
    pic: s(raw.pic).slice(0, 40),
    status: isWorkStatus(raw.status) ? raw.status : "",
    source: isGrowthSource(raw.source) ? raw.source : "",
    brandId: s(raw.brandId).slice(0, 40),
    from: isYmd(raw.from) ? raw.from : "",
    to: isYmd(raw.to) ? raw.to : "",
    showClosed: raw.showClosed === true,
    showArchived: raw.showArchived === true,
  };
}
