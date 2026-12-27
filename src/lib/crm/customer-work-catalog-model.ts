// Tab "Danh mục việc" của hồ sơ khách (OGS-210) — luật THUẦN (không db), dùng chung server action, giao diện và test
// (customer-work-catalog-model.test.ts).
// Cây: Nhãn (CustomerBrand của khách) → Dự án cấp từ phụ lục (Annex) của Nhãn đó → Việc → Việc con (bảng Subtask).
//  - Dự án không cấp từ phụ lục của khách này → nhóm "Chưa gắn nhãn".
//  - Việc thuộc dự án (qua Epic) → dưới dự án đó. Việc không thuộc dự án mà có Nhãn của khách → dưới Nhãn, nhóm "Không thuộc dự án".
//    Không Nhãn, không dự án → "Chưa gắn nhãn" / "Không thuộc dự án".
//  - Mỗi việc / dự án đúng 1 chỗ (gộp theo id) — cùng bản ghi với màn Công việc và Dự án, không sao chép.
// Lọc theo cột của bảng việc: Mã / Tiêu đề (không dấu) · PIC · Hạn (bộ lọc ?due= của customer-work-model) · Trạng thái — trên URL.

import { firstParam, type UrlCodec } from "@/lib/url-state-model";
import { isCustomerWorkFilter, matchesCustomerWorkFilter, type CustomerWorkFilter, type CustomerWorkStatus } from "@/lib/crm/customer-work-model";
import { isWorkStatus, type WorkStatus } from "@/lib/work-item-status";

export interface CatalogPerson {
  id: string;
  name: string;
  avatarUrl: string | null;
}

export interface CatalogSubtask {
  id: string;
  title: string;
  status: CustomerWorkStatus;
  assigneeId: string | null;
  assignee: CatalogPerson | null;
  /** Hạn (ngày) — ISO UTC-midnight của ngày GMT+7. */
  deadline: string | null;
}

export interface CatalogTask {
  id: string;
  /** Mã chính TASK-#### (mã cũ "OGS-55" khi chưa đánh số; "" khi thiếu cả hai). */
  code: string;
  /** Khoá cũ KEY-n — chỉ để ô tìm khớp, KHÔNG hiện ra màn hình (OGS-331). */
  legacyCode: string | null;
  title: string;
  spaceId: string;
  spaceName: string;
  status: CustomerWorkStatus;
  assigneeId: string | null;
  assignee: CatalogPerson | null;
  deadline: string | null;
  deadlineAt: string | null;
  /** Hạn thật (ngày giờ) — ISO. */
  due: string | null;
  /** Dự án của việc (qua Epic) — chỉ khi người xem xem được dự án; null = không thuộc dự án. */
  projectId: string | null;
  /** Nhãn của việc — chỉ khi là Nhãn của khách đang xem. */
  brandId: string | null;
  /** Gắn thẳng với khách (bảng nối) — gỡ được ở tab. */
  linked: boolean;
  subtasks: CatalogSubtask[];
}

export interface CatalogProject {
  id: string;
  code: string | null;
  name: string;
  spaceId: string;
  spaceName: string;
  status: string;
  owner: CatalogPerson | null;
  /** Nhãn của khách mà phụ lục cấp dự án này thuộc về; null = không cấp từ phụ lục của khách → "Chưa gắn nhãn". */
  brandId: string | null;
  /** Gắn thẳng với khách (bảng nối crm_customer_project) — gỡ được ở tab. */
  linked: boolean;
}

export interface CatalogBrand {
  id: string;
  name: string;
  archived: boolean;
}

export interface CatalogData {
  brands: readonly CatalogBrand[];
  projects: readonly CatalogProject[];
  tasks: readonly CatalogTask[];
}

export interface CatalogProjectNode {
  project: CatalogProject;
  tasks: CatalogTask[];
}

export interface CatalogGroupNode {
  /** id Nhãn, hoặc UNBRANDED_GROUP. */
  key: string;
  /** null = nhóm "Chưa gắn nhãn". */
  brand: CatalogBrand | null;
  projects: CatalogProjectNode[];
  /** Nhóm "Không thuộc dự án". */
  looseTasks: CatalogTask[];
}

export const UNBRANDED_GROUP = "__unbranded";

/**
 * Nhãn của dự án: Nhãn lưu ở dự án (OGS-218, ghi lúc cấp PRJ); dự án cũ trống → theo phụ lục. Chỉ Nhãn / phụ lục của chính khách này mới
 * tính (của khách khác → không nhãn).
 */
export function projectBrandId(
  project: {
    brand?: { id: string; customerId: string } | null;
    annex?: { brandId: string; clientId: string } | null;
    issuedAnnex?: { brandId: string; clientId: string } | null;
  },
  customerId: string,
): string | null {
  if (project.brand) return project.brand.customerId === customerId ? project.brand.id : null;
  for (const a of [project.annex, project.issuedAnnex]) if (a && a.clientId === customerId) return a.brandId;
  return null;
}

/** Gộp theo id, giữ lần đầu (mỗi bản ghi 1 chỗ). */
export function uniqueById<T extends { id: string }>(rows: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const r of rows) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    out.push(r);
  }
  return out;
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "vi");

/**
 * Dựng cây. `tasks` truyền vào đã lọc (nếu có lọc) — `filtered` = đang lọc: ẩn dự án / Nhãn không còn việc khớp. Không lọc: hiện mọi dự
 * án; Nhãn còn dùng (chưa lưu trữ) luôn hiện kể cả trống; Nhãn đã lưu trữ và nhóm "Chưa gắn nhãn" chỉ hiện khi có nội dung.
 */
export function buildCatalogTree(data: { brands: readonly CatalogBrand[]; projects: readonly CatalogProject[]; tasks: readonly CatalogTask[] }, filtered = false): CatalogGroupNode[] {
  const brandIds = new Set(data.brands.map((b) => b.id));
  const groupKeyOf = (brandId: string | null) => (brandId && brandIds.has(brandId) ? brandId : UNBRANDED_GROUP);
  const projects = uniqueById(data.projects);
  const projectIds = new Set(projects.map((p) => p.id));
  const tasksByProject = new Map<string, CatalogTask[]>();
  const looseByGroup = new Map<string, CatalogTask[]>();
  for (const t of uniqueById(data.tasks)) {
    if (t.projectId && projectIds.has(t.projectId)) tasksByProject.set(t.projectId, [...(tasksByProject.get(t.projectId) ?? []), t]);
    else {
      const key = groupKeyOf(t.brandId);
      looseByGroup.set(key, [...(looseByGroup.get(key) ?? []), t]);
    }
  }
  const projectsByGroup = new Map<string, CatalogProjectNode[]>();
  for (const p of projects) {
    const tasks = tasksByProject.get(p.id) ?? [];
    if (filtered && tasks.length === 0) continue;
    const key = groupKeyOf(p.brandId);
    projectsByGroup.set(key, [...(projectsByGroup.get(key) ?? []), { project: p, tasks }]);
  }
  const groups: CatalogGroupNode[] = [];
  const push = (key: string, brand: CatalogBrand | null, keepEmpty: boolean) => {
    const node: CatalogGroupNode = { key, brand, projects: projectsByGroup.get(key) ?? [], looseTasks: looseByGroup.get(key) ?? [] };
    if (node.projects.length > 0 || node.looseTasks.length > 0 || keepEmpty) groups.push(node);
  };
  for (const b of uniqueById(data.brands).sort(byName)) push(b.id, b, !filtered && !b.archived);
  push(UNBRANDED_GROUP, null, false);
  return groups;
}

/** Số việc (không tính việc con) trong 1 nhóm. */
export function groupTaskCount(group: CatalogGroupNode): number {
  return group.looseTasks.length + group.projects.reduce((s, p) => s + p.tasks.length, 0);
}

// ---------- Lọc theo cột ----------

/** PIC = "none" → việc chưa giao. */
export const PIC_NONE = "none";

export interface CatalogFilter {
  /** Mã / Tiêu đề. */
  q: string;
  /** "" = mọi người; PIC_NONE = chưa giao; còn lại = id người. */
  pic: string;
  /** "" = mọi trạng thái. */
  status: WorkStatus | "";
  /** Cột Hạn — cùng bộ lọc ?due= thẻ Tổng quan dẫn tới. */
  due: CustomerWorkFilter;
}

export const EMPTY_CATALOG_FILTER: CatalogFilter = { q: "", pic: "", status: "", due: "all" };

const Q_MAX = 100;
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

export function isCatalogFiltered(f: CatalogFilter): boolean {
  return f.q.trim() !== "" || f.pic !== "" || f.status !== "" || f.due !== "all";
}

/** Bộ lọc trên URL (?q=&pic=&status=&due=) — giá trị lạ bị bỏ. */
export const catalogFilterCodec: UrlCodec<CatalogFilter> = {
  keys: ["q", "pic", "status", "due"],
  parse: (params) => {
    const pic = firstParam(params, "pic");
    const status = firstParam(params, "status");
    const due = firstParam(params, "due");
    return {
      q: firstParam(params, "q").slice(0, Q_MAX),
      pic: pic === PIC_NONE || ID_RE.test(pic) ? pic : "",
      status: isWorkStatus(status) ? status : "",
      due: isCustomerWorkFilter(due) ? due : "all",
    };
  },
  write: (f) => {
    const out = new URLSearchParams();
    const q = f.q.trim().slice(0, Q_MAX);
    if (q) out.set("q", q);
    if (f.pic) out.set("pic", f.pic);
    if (f.status) out.set("status", f.status);
    if (f.due !== "all") out.set("due", f.due);
    return out;
  },
};

/** Chữ so không dấu, không phân biệt hoa thường. */
export function foldCatalogText(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase().replace(/\s+/g, " ").trim();
}

interface RowFacts {
  title: string;
  code?: string | null;
  legacyCode?: string | null;
  status: string;
  assigneeId: string | null;
  deadline?: string | null;
  deadlineAt?: string | null;
}

function rowMatches(row: RowFacts, f: CatalogFilter, now: Date): boolean {
  const q = foldCatalogText(f.q);
  if (q && ![row.title, row.code ?? "", row.legacyCode ?? ""].some((s) => foldCatalogText(s).includes(q))) return false;
  if (f.pic === PIC_NONE ? row.assigneeId !== null : f.pic !== "" && row.assigneeId !== f.pic) return false;
  if (f.status && row.status !== f.status) return false;
  return matchesCustomerWorkFilter(row, f.due, now);
}

/**
 * Việc qua bộ lọc: việc tự khớp → giữ đủ việc con; việc không khớp nhưng có việc con khớp → giữ việc, chỉ hiện việc con khớp; không
 * khớp gì → null.
 */
export function filterCatalogTask(task: CatalogTask, f: CatalogFilter, now: Date): CatalogTask | null {
  if (!isCatalogFiltered(f)) return task;
  if (rowMatches(task, f, now)) return task;
  const subtasks = task.subtasks.filter((s) => rowMatches(s, f, now));
  return subtasks.length > 0 ? { ...task, subtasks } : null;
}

export function filterCatalogTasks(tasks: readonly CatalogTask[], f: CatalogFilter, now: Date): CatalogTask[] {
  return tasks.flatMap((t) => {
    const kept = filterCatalogTask(t, f, now);
    return kept ? [kept] : [];
  });
}

/** Người trong ô lọc PIC: người làm của việc + việc con (gộp, xếp theo tên). */
export function catalogPeople(tasks: readonly CatalogTask[]): CatalogPerson[] {
  const map = new Map<string, CatalogPerson>();
  for (const t of tasks) {
    if (t.assignee) map.set(t.assignee.id, t.assignee);
    for (const s of t.subtasks) if (s.assignee) map.set(s.assignee.id, s.assignee);
  }
  return [...map.values()].sort(byName);
}
