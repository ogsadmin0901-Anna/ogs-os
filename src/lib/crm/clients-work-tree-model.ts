// OGS-247 — cây việc dùng chung của tab "Danh mục việc" (Mockup Phần 4) và tab "Vận hành thương mại" (Phần 5) của màn Khách hàng V6.3.
// THUẦN (server + trình duyệt + test) — test: clients-work-tree-model.test.ts. Lớp DB: clients-work-tree-server.ts.
//  - Cây: Nhãn hàng → Dự án → Việc chính → Việc con. Việc chưa có dự án → nhóm "Việc trước hợp đồng" của nhãn. Việc không có nhãn (và dự án
//    không có nhãn) → thẻ "Chưa gắn nhãn" (giữ như OGS-210).
//  - Nhãn của việc: nhãn của dự án (nếu dự án có nhãn của khách đang xem) → nhãn lưu ở việc. Mỗi việc đúng 1 chỗ (cùng bản ghi với Công việc).
//  - Lọc theo dòng (Tìm việc trong mã + tên, PIC, Trạng thái, Từ ngày / Đến ngày theo hạn): việc chính khớp → giữ đủ việc con; việc chính không
//    khớp nhưng có việc con khớp → vẫn hiện việc chính (làm mờ) và chỉ các việc con khớp. Lọc theo phạm vi (Nguồn tăng trưởng, Nhãn hàng): bỏ
//    cả việc (việc con theo nguồn của việc chính).
//  - Đếm "<n> việc" của nhãn / tab nguồn = việc chính + việc con (sau lọc).

import { isWorkStatus, type WorkStatus } from "@/lib/work-item-status";
import { isGrowthSource, type GrowthSource, GROWTH_SOURCES } from "@/lib/crm/growth-source-model";
import { isYmd, type Ymd } from "@/lib/calendar-time";

export interface TreePerson {
  id: string;
  name: string;
}

export interface TreeSubtask {
  id: string;
  /** Mã việc con (vd OGS-202.1) — "" khi việc chính chưa có mã. */
  code: string;
  title: string;
  status: string;
  assignee: TreePerson | null;
  /** Hạn "YYYY-MM-DD" (ngày giờ VN) hoặc null. */
  due: Ymd | null;
}

export interface TreeTask {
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
}

export const EMPTY_TREE_FILTER: WorkTreeFilter = { q: "", pic: "", status: "", source: "", brandId: "", from: "", to: "" };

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

/** Áp bộ lọc lên việc. `onlySourced` = tab Vận hành thương mại "Tất cả": chỉ việc đã gắn nguồn. */
export function filterTreeTasks(data: Pick<WorkTreeData, "brands" | "projects" | "tasks">, f: WorkTreeFilter, onlySourced = false): ShownTask[] {
  const brandIds = new Set(data.brands.map((b) => b.id));
  const projectBrand = new Map(data.projects.map((p) => [p.id, p.brandId]));
  const byRow = rowFiltered(f);
  const out: ShownTask[] = [];
  for (const task of data.tasks) {
    if (onlySourced && !task.source) continue;
    if (f.source && task.source !== f.source) continue;
    if (f.brandId && taskBrandId(task, projectBrand, brandIds) !== f.brandId) continue;
    if (!byRow || rowMatches(task, f)) {
      out.push({ task, dimmed: false });
      continue;
    }
    const subtasks = task.subtasks.filter((s) => rowMatches(s, f));
    if (subtasks.length > 0) out.push({ task: { ...task, subtasks }, dimmed: true });
  }
  return out;
}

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

// ---------- Dựng cây ----------

export interface TreeProjectNode {
  /** null = nhóm "Việc trước hợp đồng" (việc chưa có dự án). */
  project: TreeProject | null;
  tasks: ShownTask[];
}

export interface TreeBrandNode {
  key: string;
  /** null = thẻ "Chưa gắn nhãn". */
  brand: TreeBrand | null;
  groups: TreeProjectNode[];
  count: number;
}

export const UNBRANDED_KEY = "__unbranded";
export const PRE_CONTRACT_KEY = "__pre";

const PROJECT_ORDER = (a: TreeProject, b: TreeProject) => (a.code ?? "\uffff").localeCompare(b.code ?? "\uffff", "vi", { numeric: true }) || a.name.localeCompare(b.name, "vi");

/**
 * Dựng cây từ các việc đã lọc. Chỉ hiện nhãn / dự án có việc. Nhãn xếp theo tên khách rồi tên nhãn; "Chưa gắn nhãn" cuối. Trong nhãn: dự án
 * theo mã PRJ, "Việc trước hợp đồng" cuối.
 */
export function buildWorkTree(data: Pick<WorkTreeData, "brands" | "projects">, shown: readonly ShownTask[]): TreeBrandNode[] {
  const brandIds = new Set(data.brands.map((b) => b.id));
  const projectById = new Map(data.projects.map((p) => [p.id, p]));
  const projectBrand = new Map(data.projects.map((p) => [p.id, p.brandId]));
  const groups = new Map<string, Map<string, ShownTask[]>>();
  for (const s of shown) {
    const brandKey = taskBrandId(s.task, projectBrand, brandIds) ?? UNBRANDED_KEY;
    const projectKey = s.task.projectId && projectById.has(s.task.projectId) ? s.task.projectId : PRE_CONTRACT_KEY;
    const byProject = groups.get(brandKey) ?? new Map<string, ShownTask[]>();
    byProject.set(projectKey, [...(byProject.get(projectKey) ?? []), s]);
    groups.set(brandKey, byProject);
  }
  const nodeOf = (key: string, brand: TreeBrand | null): TreeBrandNode | null => {
    const byProject = groups.get(key);
    if (!byProject) return null;
    const projects = [...byProject.keys()]
      .filter((k) => k !== PRE_CONTRACT_KEY)
      .map((k) => projectById.get(k)!)
      .sort(PROJECT_ORDER)
      .map((p): TreeProjectNode => ({ project: p, tasks: byProject.get(p.id)! }));
    const pre = byProject.get(PRE_CONTRACT_KEY);
    const nodes = pre ? [...projects, { project: null, tasks: pre }] : projects;
    return { key, brand, groups: nodes, count: nodes.reduce((n, g) => n + countWork(g.tasks), 0) };
  };
  const brands = [...data.brands].sort((a, b) => a.customerName.localeCompare(b.customerName, "vi") || a.name.localeCompare(b.name, "vi"));
  const out = brands.map((b) => nodeOf(b.id, b)).filter((n): n is TreeBrandNode => n !== null);
  const unbranded = nodeOf(UNBRANDED_KEY, null);
  return unbranded ? [...out, unbranded] : out;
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
  };
}
