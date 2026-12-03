import { isClosedGoalStatus } from "@/lib/goal-status";
import { quarterLabel } from "@/lib/date-range";
import type { GoalKrItem, GoalListNode, GoalPerson } from "@/lib/goal-types";

// Lọc cây goal (thuần, không React) — giữ goal cha làm NGỮ CẢNH khi chỉ goal con khớp.

export const ALL = "all";
export const NONE = "__none__";
export const OPEN = "open";

export interface GoalTreeFilters {
  query: string;
  /** ALL | NONE (chưa gán) | userId */
  ownerId: string;
  /** ALL | OPEN (chưa khép lại) | GoalStatus */
  status: string;
  /** ALL | NONE | productId */
  productId: string;
  /** ALL | NONE (chưa có ngày) | "Q4/2026" — theo ngày mục tiêu */
  quarter: string;
}

export const EMPTY_FILTERS: GoalTreeFilters = { query: "", ownerId: ALL, status: ALL, productId: ALL, quarter: ALL };

export interface FilteredGoalNode extends GoalListNode {
  /** false = chỉ hiện để giữ ngữ cảnh (goal con bên dưới mới khớp). */
  matched: boolean;
  /** KR hiển thị dưới goal (đã lọc theo từ khoá nếu goal không tự khớp). */
  visibleKrs: GoalKrItem[];
  children: FilteredGoalNode[];
}

const norm = (s: string) => s.toLocaleLowerCase("vi").normalize("NFC");

/** Lọc cấp goal, KHÔNG xét người phụ trách (xét riêng vì có thể khớp qua KR). */
function matchesGoalFilters(g: GoalListNode, f: GoalTreeFilters): boolean {
  if (f.productId !== ALL && (f.productId === NONE ? g.product != null : g.product?.id !== f.productId)) return false;
  if (f.status === OPEN && isClosedGoalStatus(g.status)) return false;
  if (f.status !== ALL && f.status !== OPEN && g.status !== f.status) return false;
  if (f.quarter !== ALL) {
    const q = quarterLabel(g.endDate);
    if (f.quarter === NONE ? q != null : q !== f.quarter) return false;
  }
  return true;
}

export function filterGoalTree(nodes: GoalListNode[], f: GoalTreeFilters): FilteredGoalNode[] {
  const q = norm(f.query.trim());
  const byPerson = f.ownerId !== ALL && f.ownerId !== NONE;
  const out: FilteredGoalNode[] = [];
  for (const g of nodes) {
    const children = filterGoalTree(g.children, f);
    const titleHit = !q || norm(g.title).includes(q);
    const queryKrs = q ? g.keyResults.filter((kr) => norm(kr.title).includes(q)) : g.keyResults;
    const goalLevelOk = matchesGoalFilters(g, f);
    const ownerOk = f.ownerId === ALL || (f.ownerId === NONE ? g.owner == null : g.owner?.id === f.ownerId);

    // 1) Goal tự khớp (người phụ trách + bộ lọc + từ khoá).
    if (goalLevelOk && ownerOk && (titleHit || queryKrs.length > 0)) {
      out.push({ ...g, matched: true, visibleKrs: titleHit ? g.keyResults : queryKrs, children });
      continue;
    }
    // 2) Lọc theo 1 người: goal của người khác nhưng có KR người đó phụ trách → hiện goal làm ngữ cảnh + chỉ KR của họ.
    const personKrs = byPerson && goalLevelOk ? queryKrs.filter((kr) => kr.owner?.id === f.ownerId) : [];
    if (personKrs.length > 0 || children.length > 0) {
      out.push({ ...g, matched: false, visibleKrs: personKrs, children });
    }
  }
  return out;
}

export function isFiltering(f: GoalTreeFilters): boolean {
  return f.query.trim() !== "" || f.ownerId !== ALL || f.status !== ALL || f.productId !== ALL || f.quarter !== ALL;
}

function walk(nodes: GoalListNode[], visit: (g: GoalListNode) => void) {
  for (const g of nodes) {
    visit(g);
    walk(g.children, visit);
  }
}

export function countMatched(nodes: FilteredGoalNode[]): number {
  let n = 0;
  const go = (ns: FilteredGoalNode[]) => ns.forEach((g) => { if (g.matched) n++; go(g.children); });
  go(nodes);
  return n;
}

export function countGoals(nodes: GoalListNode[]): number {
  let n = 0;
  walk(nodes, () => n++);
  return n;
}

const QUARTER_LABEL = /^Q[1-4]\/\d{4}$/;

/**
 * Quý theo ngày mục tiêu, sắp theo thời gian. `extra`: quý luôn có trong ô dù chưa có goal
 * (EXC-1949: tab OKRs ở /leaderboard mặc định quý hiện tại, kể cả quý chưa có goal).
 */
export function collectQuarters(nodes: GoalListNode[], extra: readonly string[] = []): string[] {
  const set = new Set<string>();
  walk(nodes, (g) => {
    const q = quarterLabel(g.endDate);
    if (q) set.add(q);
  });
  for (const q of extra) if (QUARTER_LABEL.test(q)) set.add(q);
  const key = (q: string) => {
    const [quarter, year] = q.slice(1).split("/");
    return Number(year) * 10 + Number(quarter);
  };
  return [...set].sort((a, b) => key(a) - key(b));
}

/** Người phụ trách goal VÀ KR (để PIC của KR lọc ra được KR của mình). */
export function collectOwners(nodes: GoalListNode[]): GoalPerson[] {
  const map = new Map<string, GoalPerson>();
  const add = (p: GoalPerson) => map.set(p.id, { id: p.id, name: p.name, avatarUrl: p.avatarUrl ?? null });
  walk(nodes, (g) => {
    if (g.owner) add(g.owner);
    for (const kr of g.keyResults) if (kr.owner) add(kr.owner);
  });
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "vi"));
}

export function collectProducts(nodes: GoalListNode[]): { id: string; name: string }[] {
  const map = new Map<string, string>();
  walk(nodes, (g) => { if (g.product) map.set(g.product.id, g.product.name); });
  return [...map].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "vi"));
}
