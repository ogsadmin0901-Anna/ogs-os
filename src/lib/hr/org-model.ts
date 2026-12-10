// Sơ đồ tổ chức (OGS-21) — logic thuần dùng chung server + client (không import db). Test: org-model.test.ts.
// Quy tắc: phòng chính (Employee.departmentId) + 0..n phòng kiêm nhiệm (không trùng phòng chính); mỗi phòng tối đa 1 Trưởng phòng.
// Số người của 1 phòng = NV chưa nghỉ việc có phòng đó là chính hoặc kiêm nhiệm, mỗi người 1 lần, KHÔNG cộng phòng con.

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
}

/** Số người từng phòng (NV chưa nghỉ việc, chính hoặc kiêm nhiệm, mỗi người 1 lần / phòng, không cộng phòng con). */
export function countDepartmentMembers(members: readonly OrgMemberInput[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const m of members) {
    if (m.status === "RESIGNED") continue;
    for (const id of membershipOf(m.departmentId, m.secondaryDepartmentIds)) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

export type MemberRole = "PRIMARY" | "SECONDARY";
export const MEMBER_ROLE_LABEL: Record<MemberRole, string> = { PRIMARY: "Chính", SECONDARY: "Kiêm nhiệm" };

/**
 * Thành viên của 1 phòng (khớp số người trên nút): NV chưa nghỉ việc có phòng là chính hoặc kiêm nhiệm. Trưởng phòng đứng đầu,
 * còn lại theo tên.
 */
export function departmentMembers<M extends OrgMemberInput>(
  departmentId: string,
  headId: string | null | undefined,
  members: readonly M[],
): (M & { role: MemberRole; isHead: boolean })[] {
  const out: (M & { role: MemberRole; isHead: boolean })[] = [];
  for (const m of members) {
    if (m.status === "RESIGNED") continue;
    const role: MemberRole | null =
      m.departmentId === departmentId ? "PRIMARY" : m.secondaryDepartmentIds.includes(departmentId) ? "SECONDARY" : null;
    if (role) out.push({ ...m, role, isHead: !!headId && m.id === headId });
  }
  return out.sort((a, b) => Number(b.isHead) - Number(a.isHead) || a.fullName.localeCompare(b.fullName, "vi"));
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
