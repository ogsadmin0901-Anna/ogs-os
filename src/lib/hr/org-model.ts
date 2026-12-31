// Sơ đồ tổ chức (OGS-21) — logic thuần dùng chung server + client (không import db). Test: org-model.test.ts.
// Quy tắc: phòng chính (Employee.departmentId) + 0..n phòng kiêm nhiệm (không trùng phòng chính); mỗi phòng tối đa 1 Trưởng phòng.
// Headcount (OGS-420) = hồ sơ chưa nghỉ việc, không Bot, mỗi người 1 lần ở phòng chính (kiêm nhiệm không cộng), KHÔNG cộng phòng con.

import { flattenTree, type TreeNode } from "@/lib/hr/hr-model";

export const MAX_SECONDARY_DEPARTMENTS = 20;

/** Phòng kiêm nhiệm sau khi chuẩn hoá: bỏ trùng, bỏ phòng chính (đổi phòng chính sang 1 phòng kiêm nhiệm → bỏ dòng đó). */
export function normalizeSecondaryDepartments(primaryId: string | null | undefined, ids: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (!id || id === primaryId || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/** Mọi phòng NV đang thuộc (chính + kiêm nhiệm). */
export function membershipOf(primaryId: string | null | undefined, secondaryIds: readonly string[]): Set<string> {
  const set = new Set(secondaryIds);
  if (primaryId) set.add(primaryId);
  return set;
}

/** Phòng NV vừa rời (có trước, không còn sau) — nếu NV là Trưởng phòng của phòng đó thì xoá Trưởng phòng. */
export function departmentsLeft(before: ReadonlySet<string>, after: ReadonlySet<string>): string[] {
  return [...before].filter((id) => !after.has(id));
}

/** Chữ hiển thị danh sách phòng (lịch sử / xuất file): tên sắp theo ABC, ngăn bằng dấu phẩy; rỗng → null. */
export function departmentNamesText(ids: readonly string[], nameOf: (id: string) => string | null | undefined): string | null {
  const names = [...new Set(ids)].map((id) => nameOf(id) ?? "?").sort((a, b) => a.localeCompare(b, "vi"));
  return names.length ? names.join(", ") : null;
}

/** Tên trưởng phòng trên nút cây (chỉ tên, không kèm chữ "Trưởng phòng" — OGS-95): chưa có → "", NV nghỉ việc ghi kèm "(đã nghỉ)". */
export function headLabel(head: { fullName: string; status: string } | null | undefined): string {
  if (!head) return "";
  return head.status === "RESIGNED" ? `${head.fullName} (đã nghỉ)` : head.fullName;
}

export interface OrgMemberInput {
  id: string;
  fullName: string;
  status: string;
  departmentId: string | null;
  secondaryDepartmentIds: readonly string[];
  /** Hồ sơ gắn tài khoản Bot / tài khoản hệ thống (OGS-420) — không phải nhân sự, không đếm, không hiện. */
  isBot?: boolean;
}

// ---------- Headcount (OGS-420) — dùng chung tab 4 Tổ chức + tab 3 Nhân viên (OGS-419) ----------

/** Hồ sơ được tính headcount: chưa nghỉ việc và không gắn tài khoản Bot. */
export function isHeadcountEmployee(m: { status: string; isBot?: boolean }): boolean {
  return m.status !== "RESIGNED" && !m.isBot;
}

export interface HeadcountInput {
  status: string;
  /** Phòng chính — người chỉ được cộng 1 lần ở đây; phòng kiêm nhiệm không cộng. */
  departmentId: string | null;
  isBot?: boolean;
}

export interface HeadcountSummary {
  /** Headcount từng phòng (chỉ phòng chính, KHÔNG cộng phòng con). */
  byDepartment: Map<string, number>;
  /** Người chưa có phòng chính. */
  noDepartment: number;
  /** Tổng = tổng các phòng + người chưa có phòng = số hồ sơ tính headcount. */
  total: number;
}

/** Đếm headcount: hồ sơ chưa nghỉ việc, không Bot, mỗi người 1 lần ở phòng chính (kiêm nhiệm / hỗ trợ không cộng). */
export function countHeadcount(members: readonly HeadcountInput[]): HeadcountSummary {
  const byDepartment = new Map<string, number>();
  let noDepartment = 0;
  let total = 0;
  for (const m of members) {
    if (!isHeadcountEmployee(m)) continue;
    total += 1;
    if (m.departmentId) byDepartment.set(m.departmentId, (byDepartment.get(m.departmentId) ?? 0) + 1);
    else noDepartment += 1;
  }
  return { byDepartment, noDepartment, total };
}

export type MemberRole = "PRIMARY" | "SECONDARY";
export const MEMBER_ROLE_LABEL: Record<MemberRole, string> = { PRIMARY: "Chính", SECONDARY: "Kiêm nhiệm" };

/**
 * Thành viên của 1 phòng: hồ sơ tính headcount có phòng là chính hoặc kiêm nhiệm (nhãn Kiêm nhiệm — không cộng vào headcount).
 * Trưởng phòng đứng đầu, rồi người phòng chính, rồi kiêm nhiệm; cùng nhóm theo tên.
 */
export function departmentMembers<M extends OrgMemberInput>(
  departmentId: string,
  headId: string | null | undefined,
  members: readonly M[],
): (M & { role: MemberRole; isHead: boolean })[] {
  const out: (M & { role: MemberRole; isHead: boolean })[] = [];
  for (const m of members) {
    if (!isHeadcountEmployee(m)) continue;
    const role: MemberRole | null =
      m.departmentId === departmentId ? "PRIMARY" : m.secondaryDepartmentIds.includes(departmentId) ? "SECONDARY" : null;
    if (role) out.push({ ...m, role, isHead: !!headId && m.id === headId });
  }
  const rank = (x: { role: MemberRole; isHead: boolean }) => (x.isHead ? 0 : x.role === "PRIMARY" ? 1 : 2);
  return out.sort((a, b) => rank(a) - rank(b) || a.fullName.localeCompare(b.fullName, "vi"));
}

export interface HeadcountRow<D> {
  department: D & { depth: number };
  headcount: number;
}

/** Dòng List view: mỗi phòng 1 dòng theo thứ tự cây (thụt theo cấp, không cộng phòng con) + người chưa có phòng + Tổng. */
export function headcountRows<D extends TreeNode>(
  departments: readonly D[],
  members: readonly HeadcountInput[],
): { rows: HeadcountRow<D>[]; noDepartment: number; total: number } {
  const summary = countHeadcount(members);
  const rows = flattenTree(departments).map((department) => ({ department, headcount: summary.byDepartment.get(department.id) ?? 0 }));
  return { rows, noDepartment: summary.noDepartment, total: summary.total };
}

// ---------- Sơ đồ theo quản lý trực tiếp (OGS-420, Employee.managerId — D6) ----------

export interface OrgPersonInput {
  id: string;
  fullName: string;
  status: string;
  departmentId: string | null;
  managerId: string | null;
  isBot?: boolean;
}

export interface ReportingLines {
  /** Quản lý trực tiếp dùng trên sơ đồ. null = chưa có / đã nghỉ việc / Bot / nằm trong vòng lặp quản lý. */
  managerOf: Map<string, string | null>;
  /** Người báo cáo trực tiếp (theo tên). */
  reportsOf: Map<string, string[]>;
  /** Người nằm trong vòng lặp quản lý (A quản lý B, B quản lý A, hoặc tự quản lý mình) — bị cắt vòng. */
  cycleIds: Set<string>;
}

/** Quan hệ báo cáo đã làm sạch: bỏ quản lý không tính headcount (nghỉ việc / Bot / không có), cắt vòng lặp. */
export function resolveReportingLines(people: readonly OrgPersonInput[]): ReportingLines {
  const valid = new Map<string, OrgPersonInput>();
  for (const p of people) if (isHeadcountEmployee(p)) valid.set(p.id, p);
  const rawManager = (id: string): string | null => {
    const managerId = valid.get(id)?.managerId ?? null;
    return managerId && valid.has(managerId) ? managerId : null;
  };
  const cycleIds = new Set<string>();
  const state = new Map<string, "walking" | "done">();
  for (const start of valid.keys()) {
    if (state.has(start)) continue;
    const path: string[] = [];
    let current: string | null = start;
    while (current && !state.has(current)) {
      state.set(current, "walking");
      path.push(current);
      current = rawManager(current);
    }
    if (current && state.get(current) === "walking") for (const id of path.slice(path.indexOf(current))) cycleIds.add(id);
    for (const id of path) state.set(id, "done");
  }
  const managerOf = new Map<string, string | null>();
  const reportsOf = new Map<string, string[]>();
  for (const id of valid.keys()) {
    const managerId = cycleIds.has(id) ? null : rawManager(id);
    managerOf.set(id, managerId);
    if (managerId) reportsOf.set(managerId, [...(reportsOf.get(managerId) ?? []), id]);
  }
  const byName = (a: string, b: string) => valid.get(a)!.fullName.localeCompare(valid.get(b)!.fullName, "vi");
  for (const list of reportsOf.values()) list.sort(byName);
  return { managerOf, reportsOf, cycleIds };
}

export type OrgTreeNode<P> =
  | { kind: "person"; key: string; person: P; reportCount: number; children: OrgTreeNode<P>[] }
  | { kind: "department"; key: string; departmentId: string | null; count: number; children: OrgTreeNode<P>[] };

export interface OrgPeopleTree<P> {
  /** Gốc: người không có quản lý trực tiếp nhưng có người báo cáo (CEO), người có nhiều cấp dưới đứng trước. */
  roots: OrgTreeNode<P>[];
  /** Nhóm "Chưa có quản lý trực tiếp": người không có quản lý và không ai báo cáo, hoặc bị cắt vòng — gom theo bộ phận chính. */
  unmanaged: OrgTreeNode<P>[];
  /** Số người trên sơ đồ (= headcount). */
  total: number;
  lines: ReportingLines;
}

/**
 * Cây người theo quản lý trực tiếp: CEO → bộ phận → Manager → nhân viên. Cấp dưới cùng bộ phận chính với quản lý đứng ngay dưới quản lý;
 * cấp dưới ở bộ phận khác gom theo bộ phận (thứ tự cây phòng ban, "chưa có bộ phận" cuối). Quản lý ở phòng khác vẫn giữ người dưới mình.
 */
export function buildPeopleTree<P extends OrgPersonInput>(people: readonly P[], departments: readonly TreeNode[]): OrgPeopleTree<P> {
  const lines = resolveReportingLines(people);
  const byId = new Map<string, P>();
  for (const p of people) if (lines.managerOf.has(p.id)) byId.set(p.id, p);
  const deptOrder = new Map(flattenTree(departments).map((d, i) => [d.id, i]));
  const orderOf = (id: string | null) => (id === null ? Number.MAX_SAFE_INTEGER : (deptOrder.get(id) ?? Number.MAX_SAFE_INTEGER - 1));

  const size = new Map<string, number>();
  const sizeOf = (id: string): number => {
    const cached = size.get(id);
    if (cached !== undefined) return cached;
    const value = (lines.reportsOf.get(id) ?? []).reduce((sum, r) => sum + 1 + sizeOf(r), 0);
    size.set(id, value);
    return value;
  };

  const groupByDepartment = (ids: readonly string[], parentKey: string): OrgTreeNode<P>[] => {
    const groups = new Map<string | null, string[]>();
    for (const id of ids) {
      const dept = byId.get(id)!.departmentId;
      groups.set(dept, [...(groups.get(dept) ?? []), id]);
    }
    return [...groups.entries()]
      .sort(([a], [b]) => orderOf(a) - orderOf(b))
      .map(([departmentId, members]) => ({
        kind: "department" as const,
        key: `${parentKey}/d:${departmentId ?? "-"}`,
        departmentId,
        count: members.length,
        children: members.map(personNode),
      }));
  };

  const personNode = (id: string): OrgTreeNode<P> => {
    const person = byId.get(id)!;
    const reports = lines.reportsOf.get(id) ?? [];
    const same = reports.filter((r) => byId.get(r)!.departmentId === person.departmentId);
    const other = reports.filter((r) => byId.get(r)!.departmentId !== person.departmentId);
    return {
      kind: "person",
      key: `p:${id}`,
      person,
      reportCount: reports.length,
      children: [...same.map(personNode), ...groupByDepartment(other, `p:${id}`)],
    };
  };

  const top = [...byId.keys()].filter((id) => lines.managerOf.get(id) === null);
  const isRoot = (id: string) => !lines.cycleIds.has(id) && (lines.reportsOf.get(id)?.length ?? 0) > 0;
  const roots = top
    .filter(isRoot)
    .sort((a, b) => sizeOf(b) - sizeOf(a) || byId.get(a)!.fullName.localeCompare(byId.get(b)!.fullName, "vi"))
    .map(personNode);
  const loose = top.filter((id) => !isRoot(id)).sort((a, b) => byId.get(a)!.fullName.localeCompare(byId.get(b)!.fullName, "vi"));
  return { roots, unmanaged: groupByDepartment(loose, "u"), total: byId.size, lines };
}

/** Đếm người trên cây (kiểm tổng sơ đồ = headcount). */
export function countTreePeople<P>(nodes: readonly OrgTreeNode<P>[]): number {
  return nodes.reduce((sum, n) => sum + (n.kind === "person" ? 1 : 0) + countTreePeople(n.children), 0);
}

/** Khoá của mọi nút có con (cho Mở tất cả). */
export function expandableKeys<P>(nodes: readonly OrgTreeNode<P>[], out: string[] = []): string[] {
  for (const n of nodes) {
    if (n.children.length) {
      out.push(n.key);
      expandableKeys(n.children, out);
    }
  }
  return out;
}

export type ForestNode<T> = T & { depth: number; children: ForestNode<T>[] };

/** Cây lồng nhau (cha → con, theo thứ tự hiển thị). Dùng flattenTree nên phòng nằm trong vòng lặp cũ vẫn hiện, ở cấp gốc. */
export function buildForest<T extends TreeNode>(nodes: readonly T[]): ForestNode<T>[] {
  const roots: ForestNode<T>[] = [];
  const stack: ForestNode<T>[] = [];
  for (const flat of flattenTree(nodes)) {
    const node = { ...flat, children: [] } as ForestNode<T>;
    while (stack.length > node.depth) stack.pop();
    const parent = stack[stack.length - 1];
    if (node.depth > 0 && parent) parent.children.push(node);
    else {
      node.depth = 0;
      roots.push(node);
    }
    stack.length = node.depth;
    stack.push(node);
  }
  return roots;
}

/** Đường dẫn "Cha / Con" của 1 phòng (dừng khi gặp vòng lặp cũ). */
export function departmentPathOf(
  id: string,
  nodes: ReadonlyMap<string, { name: string; parentId: string | null }>,
): string {
  const parts: string[] = [];
  const seen = new Set<string>();
  let current: string | null = id;
  while (current && !seen.has(current)) {
    seen.add(current);
    const node = nodes.get(current);
    if (!node) break;
    parts.unshift(node.name);
    current = node.parentId;
  }
  return parts.join(" / ");
}
