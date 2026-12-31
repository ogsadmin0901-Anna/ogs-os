import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { canViewGoals, GOALS_CEO_ONLY_PREFIXES, isGoalPermissionKey, isGoalsCeo, type GoalsViewerCandidate } from "./goal-ceo-model";
import { hasPermission, type UserGrants } from "@/lib/rbac/permission-model";
import { DEFAULT_ROLE_GRANTS, V63_ROLE_GRANTS } from "@/lib/rbac/catalog";
import { v63GateAllows, v63Menu, v63RouteGate, V63_ROLE_MENU, type V63GateContext } from "@/lib/app-shell/v63-nav-model";
import { parseV63Roles, V63_ROLES } from "@/lib/rbac/v63-model";
import { buildShellNav } from "@/lib/app-shell/shell-nav-model";
import { BUILTIN_MENU, GOALS_VIEWER_PERM } from "@/lib/menu/menu-layout";
import { SEARCH_GROUP_ORDER } from "@/lib/search/global-search-model";

// OGS-267 (Anna 25/12: "remove ngay"): Goals (menu, /goals, /goals/[id], action / API / MCP goal, goal trên Lộ trình / Timeline / ô chọn goal
// của epic) CHỈ CEO = vai V6.3 CEO hoặc vai CEO cũ, kèm quyền goals.view. Admin không có vai CEO, vai Kinh doanh & Vận hành, Tài chính &
// Nhân sự, vai cũ Sale / Operation, bot đều bị chặn.

const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

interface Account {
  name: string;
  grants: UserGrants;
  roleKeys: string[];
  hasAgentToken?: boolean;
}

const keysOf = (...roles: string[]) => new Set(roles.flatMap((r) => DEFAULT_ROLE_GRANTS[r] ?? []));
const acc = (name: string, roleKeys: string[], g: Partial<UserGrants> = {}, extra: Partial<Account> = {}): Account => ({
  name,
  roleKeys,
  grants: { isAdmin: false, isSystem: false, keys: keysOf(...roleKeys), v63Role: null, ...g },
  ...extra,
});

const candidate = (a: Account): GoalsViewerCandidate => ({
  hasGoalsView: hasPermission(a.grants, "goals.view"),
  isSystem: a.grants.isSystem,
  hasAgentToken: a.hasAgentToken ?? false,
  v63Role: a.grants.v63Role,
  roleKeys: a.roleKeys,
});

// CEO V6.3: quyền mặc định v63_ceo không có goals.view — Anna cấp trong bảng phân quyền (giả lập bằng quyền riêng).
const ALLOWED: Account[] = [
  acc("CEO V6.3 có Xem Goals", ["v63_ceo"], { v63Role: "ceo", keys: new Set([...keysOf("v63_ceo"), "goals.view"]) }),
  acc("vai CEO cũ (chưa chuyển V6.3)", ["ceo"]),
  acc("vai CEO cũ + vai V6.3 khác", ["ceo", "v63_mgr"], { v63Role: "mgr" }),
  acc("Admin có vai CEO V6.3", ["admin", "v63_ceo"], { isAdmin: true, v63Role: "ceo" }),
];
const DENIED: Account[] = [
  // AC1: đúng tình huống của Trang — vai Kinh doanh & Vận hành, DB còn Xem Goals (OGS-226), còn gộp vai cũ Sale / Operation.
  acc("Kinh doanh & Vận hành (DB còn Xem Goals)", ["v63_salesops"], { v63Role: "salesops", keys: new Set([...keysOf("v63_salesops"), "goals.view", "goals.edit_own"]) }),
  acc("Kinh doanh & Vận hành + vai cũ Sale, Operation", ["v63_salesops", "sale", "operation"], { v63Role: "salesops" }),
  acc("Tài chính & Nhân sự + Xem Goals", ["v63_finppl"], { v63Role: "finppl", keys: new Set([...keysOf("v63_finppl"), "goals.view"]) }),
  acc("Tài chính & Nhân sự + vai cũ Sale", ["v63_finppl", "sale"], { v63Role: "finppl" }),
  acc("vai cũ Sale", ["sale"]),
  acc("vai cũ Operation", ["operation"]),
  acc("vai cũ QA", ["qa"]),
  acc("vai cũ Dev", ["dev"]),
  acc("Admin hệ thống (không có vai CEO)", ["admin"], { isAdmin: true }),
  acc("Admin + vai V6.3 Quản lý", ["admin", "v63_mgr"], { isAdmin: true, v63Role: "mgr" }),
  acc("Quản lý V6.3 + Xem Goals", ["v63_mgr"], { v63Role: "mgr", keys: new Set(["goals.view"]) }),
  // Bot: getUserGrants trả v63Role = null cho enum SYSTEM — ở đây giả cột vẫn "ceo" + vai CEO cũ để chắc không lọt.
  acc("bot (tài khoản SYSTEM) gán vai CEO", ["ceo"], { isSystem: true, v63Role: "ceo" }),
  acc("bot có token agent gán vai CEO", ["ceo"], { v63Role: "ceo" }, { hasAgentToken: true }),
  acc("CEO V6.3 chưa có Xem Goals (như trước)", ["v63_ceo"], { v63Role: "ceo" }),
];

test("chỗ kiểm chung: CEO (vai V6.3 hoặc vai cũ) có goals.view mới được xem Goals", () => {
  for (const a of ALLOWED) assert.equal(canViewGoals(candidate(a)), true, a.name);
  for (const a of DENIED) assert.equal(canViewGoals(candidate(a)), false, a.name);
  assert.equal(isGoalsCeo({ isSystem: false, hasAgentToken: false, v63Role: "finppl", roleKeys: [] }), false, "vai gộp không chứa CEO");
  assert.equal(isGoalsCeo({ isSystem: false, hasAgentToken: false, v63Role: "salesops", roleKeys: ["sale", "operation"] }), false);
});

const ctxOf = (a: Account): V63GateContext => ({
  isV63: a.grants.v63Role != null,
  has: (p) => hasPermission(a.grants, p),
  goalsViewer: canViewGoals(candidate(a)),
});
const PATHS = ["/goals", "/goals?create=1", "/goals/g1", "/goals/g1?tab=epics"];

test("AC1 / AC2: /goals và /goals/[id] — chặn theo đường dẫn với MỌI người không phải CEO, CEO mở được", () => {
  for (const path of PATHS) assert.deepEqual(v63RouteGate(path), { kind: "goals" }, path);
  for (const a of ALLOWED) for (const path of PATHS) assert.equal(v63GateAllows(v63RouteGate(path)!, ctxOf(a)), true, `${a.name} ${path}`);
  for (const a of DENIED) for (const path of PATHS) assert.equal(v63GateAllows(v63RouteGate(path)!, ctxOf(a)), false, `${a.name} ${path}`);
  // Không truyền goalsViewer = không được xem (kể cả có mọi quyền).
  assert.equal(v63GateAllows({ kind: "goals" }, { isV63: true, has: () => true }), false);
  assert.deepEqual([...GOALS_CEO_ONLY_PREFIXES], ["/goals"]);
  for (const path of ["/goalsx", "/ceo?tab=goals", "/spaces/s1/roadmap", "/spaces/s1/timeline"]) {
    assert.notDeepEqual(v63RouteGate(path), { kind: "goals" }, path);
  }
});

test("AC1: menu V6.3 — mục Mục tiêu chỉ hiện với người được xem Goals, ở mọi vai", () => {
  for (const role of V63_ROLES) {
    const all = () => true;
    assert.equal(v63Menu(role, all).some((i) => i.key === "goals"), false, `${role} không có ngữ cảnh`);
    assert.equal(v63Menu(role, all, {}, { goalsViewer: false }).some((i) => i.key === "goals"), false, `${role} không phải CEO`);
  }
  const salesops = DENIED[0];
  // OGS-272: mã cũ salesops đọc thành Quản lý kinh doanh (parseV63Role) — vẫn không có Goals.
  const nav = buildShellNav({
    v63Roles: parseV63Roles("salesops"),
    has: (p) => hasPermission(salesops.grants, p),
    goalsViewer: canViewGoals(candidate(salesops)),
    legacyAccess: { ceoView: false, financeView: false, commerceView: true, companyHubView: true, projectsView: false, dataHubView: false, hrView: false },
    spaces: [],
    label: (k) => k,
  });
  assert.deepEqual(nav.navItems.map((i) => i.key).filter((k) => k === "goals"), [], "Kinh doanh & Vận hành không còn mục Goals");
  // OGS-272: bỏ menu Kinh doanh & Vận hành (nơi duy nhất có vị trí mục Mục tiêu) — không menu V6.3 nào còn mục này.
  for (const role of V63_ROLES) assert.ok(!V63_ROLE_MENU[role].flat().includes("goals"), role);
});

test("AC1: menu cũ — mục Goals theo cổng riêng GOALS_VIEWER_PERM (không theo goals.view)", () => {
  assert.equal(BUILTIN_MENU.find((b) => b.key === "goals")?.perm, GOALS_VIEWER_PERM);
  const layout = read("src/app/(dashboard)/layout.tsx");
  assert.match(layout, /perm === GOALS_VIEWER_PERM\s*\?\s*shellNav\.goalsViewer/);
  const server = read("src/lib/app-shell/shell-nav-server.ts");
  assert.match(server, /canViewGoalsUser\(userId\)/);
  // Danh sách quyền gửi xuống giao diện / GET /me bỏ goals.* khi không được xem Goals.
  assert.match(server, /permissionKeysOf\(grants\)\s*\.filter\(\(k\) => goalsViewer \|\| !isGoalPermissionKey\(k\)\)/);
  assert.equal(isGoalPermissionKey("goals.view"), true);
  assert.equal(isGoalPermissionKey("goals.edit_own"), true);
  assert.equal(isGoalPermissionKey("products.view"), false);
});

test("quyền mặc định: vai Kinh doanh & Vận hành và Tài chính & Nhân sự không có quyền Goals nào", () => {
  for (const role of ["v63_finppl", "v63_fin", "v63_ppl", "v63_mgr", "v63_staff"] as const) {
    assert.equal(DEFAULT_ROLE_GRANTS[role].some(isGoalPermissionKey), false, role);
    assert.equal(V63_ROLE_GRANTS[role].some(isGoalPermissionKey), false, role);
  }
});

test("AC3: tìm kiếm toàn cục không có nhóm goal / KR và không đọc bảng goal", () => {
  assert.deepEqual([...SEARCH_GROUP_ORDER].sort(), ["customer", "deal", "project", "task"]);
  for (const rel of ["src/lib/search/search-core.ts", "src/lib/search/global-search-model.ts"]) {
    assert.doesNotMatch(read(rel), /\.goal\.|goalKeyResult|goals?\s*:/i, rel);
  }
});

// ---------- Nối dây máy chủ ----------

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith(".generated.ts")) out.push(p);
  }
  return out;
}

/** Bỏ chú thích (dòng //, khối /* *\/, JSX {/* *\/}) — chỉ rà code chạy. */
function codeOnly(src: string): string {
  return src
    .replace(/\/\*[^]*?\*\//g, "")
    .split("\n")
    .map((line) => line.replace(/(^|\s)\/\/.*$/, ""))
    .join("\n");
}

test("rà: không còn chỗ nào kiểm goals.view trực tiếp (chỉ chỗ kiểm chung goal-access.ts + catalog quyền)", () => {
  const allowed = new Set(["src/lib/goal-access.ts", "src/lib/rbac/catalog.ts"]);
  const hits: string[] = [];
  for (const file of walk(join(root, "src"))) {
    const rel = relative(root, file).split("\\").join("/");
    if (allowed.has(rel)) continue;
    if (/["'`]goals\.view["'`]/.test(codeOnly(readFileSync(file, "utf8")))) hits.push(rel);
  }
  assert.deepEqual(hits, [], `còn kiểm goals.view trực tiếp: ${hits.join(", ")}`);
  // goal-access.ts: goals.view chỉ nằm trong canViewGoalsUser.
  const access = codeOnly(read("src/lib/goal-access.ts"));
  assert.equal(access.match(/"goals\.view"/g)?.length, 1);
  assert.match(access, /export const canViewGoalsUser = cache\(async \(userId: string\)[^]*?hasPermission\(grants, "goals\.view"\)[^]*?canViewGoals\(\{/);
});

test("nối dây: mọi action / API / MCP goal đi qua chỗ kiểm chung", () => {
  const access = read("src/lib/goal-access.ts");
  assert.match(access, /export async function requireGoalViewer\(\) \{\n  const session = await requireAuth\(\);\n  if \(!\(await canViewGoalsUser\(session\.user\.id\)\)\) throw new ActionError\(GOALS_DENIED\);/);
  // Sửa / xoá / ghi chú / KR / file (requireGoalEditor, requireGoalDeleter, requireGoalNoteWriter, requireKeyResultEditor, API upload-goal) qua getGoalAccess.
  assert.match(access, /export async function getGoalAccess\([^)]*\): Promise<GoalAccess> \{\n  if \(!\(await canViewGoalsUser\(session\.user\.id\)\)\) throw new ActionError\(GOALS_DENIED\);/);
  for (const fn of ["requireGoalEditor", "requireGoalDeleter", "requireGoalNoteWriter"]) {
    assert.match(access, new RegExp(`export async function ${fn}[^]*?await getGoalAccess\\(`), fn);
  }
  assert.match(access, /export async function requireKeyResultEditor[^]*?canEditKeyResultOf\(/);
  assert.match(access, /export async function canEditKeyResultOf[^]*?await getGoalAccess\(/);
  assert.match(read("src/app/api/upload-goal/route.ts"), /authorize: async \(_session, goalId\) => \(await requireGoalEditor\(goalId\)\)/);

  // Mọi action export của các file goal: dòng kiểm đầu tiên là 1 hàm của goal-access (hoặc gọi action goal đã kiểm).
  const guard = /requireGoalViewer\(|requireGoalEditor\(|requireGoalDeleter\(|requireGoalNoteWriter\(|requireKeyResultEditor\(|canViewGoalsUser\(|getGoalAccess\(/;
  const files = [
    "src/actions/goals.ts",
    "src/actions/goal-attachments.ts",
    "src/actions/goal-business.ts",
    "src/actions/goal-epics.ts",
    "src/actions/goal-key-results.ts",
    "src/actions/goal-kr-detail.ts",
    "src/actions/goal-meetings.ts",
    "src/actions/goal-notes.ts",
    "src/actions/goal-updates.ts",
  ];
  for (const rel of files) {
    const src = read(rel);
    const bodies = [...src.matchAll(/export async function (\w+)\([^]*?\n\}(?=\n|$)/g)];
    assert.ok(bodies.length > 0, rel);
    for (const [body, name] of bodies) {
      // Sửa / xoá update / ghi chú: qua loadUpdateForWrite (requireGoalViewer) / loadNoteForWrite (requireGoalNoteWriter).
      const ok = guard.test(body) || /loadUpdateForWrite\(|loadNoteForWrite\(/.test(body);
      assert.ok(ok, `${rel} ${name} không qua chỗ kiểm chung`);
    }
  }
  assert.match(read("src/actions/goal-notes.ts"), /async function loadNoteForWrite\(id: string\) \{[^]*?await requireGoalNoteWriter\(note\.goalId\);/);
  assert.match(read("src/actions/goal-updates.ts"), /async function loadUpdateForWrite\(id: string\) \{\n  const session = await requireGoalViewer\(\);/);
  assert.match(read("src/actions/goals.ts"), /export async function createGoal\(input: unknown\) \{\n  await requireGoalViewer\(\);/);
  // Bình luận goal: người viết + người nhận thông báo.
  const comments = read("src/actions/comments.ts");
  assert.match(comments, /async function resolveGoalParent[^]*?await requireGoalViewer\(\);/);
  assert.match(comments, /if \(scope\.ref\.key === "goalId"\) return canViewGoalsUser\(userId\);/);
  // MCP list_goals: getGoalTree (requireGoalViewer) — tài khoản không phải CEO / bot bị từ chối.
  assert.match(read("src/lib/mcp/tools-overview.ts"), /list_goals: async[^]*?await getGoalTree\(\)/);
  assert.match(read("src/actions/goals.ts"), /export async function getGoalTree\(\)[^\n]*\{\n  const session = await requireGoalViewer\(\);/);
});

test("nối dây: trang /goals, /goals/[id] → màn Không có quyền; luật đường dẫn kiểm cho MỌI người", () => {
  for (const rel of ["src/app/(dashboard)/goals/page.tsx", "src/app/(dashboard)/goals/[id]/page.tsx"]) {
    const src = read(rel);
    assert.match(src, /if \(!\(await canViewGoalsUser\([\w.]+\)\)\) forbidden\(\);/, rel);
    assert.doesNotMatch(src, /redirect\("\/calendar"\)/, rel);
  }
  assert.match(read("src/app/(dashboard)/goals/layout.tsx"), /await enforceAreaGate\(\);/);
  const forbiddenSrc = read("src/lib/rbac/forbidden.ts");
  const at = forbiddenSrc.indexOf('if (gate.kind === "goals") return v63GateAllows(gate, { isV63: false, has: () => false, goalsViewer: await canViewGoalsUser(userId) });');
  assert.ok(at > 0);
  assert.ok(at < forbiddenSrc.indexOf("if (!isV63 && !("), "kiểm Goals trước khi cho người dùng cũ qua");
});

test("AC4: Lộ trình, Timeline, ô chọn goal của epic — ẩn phần goal với người không phải CEO, trang vẫn chạy", () => {
  assert.match(read("src/lib/product-roadmap-access.ts"), /canViewGoalsUser\(session\.user\.id\),/);
  const epics = read("src/actions/goal-epics.ts");
  assert.match(epics, /getEpicGoalPickerData[^]*?if \(!\(await canViewGoalsUser\(session\.user\.id\)\)\) return \{ canView: false, canEdit: false, goals: \[\] \};/);
  assert.match(epics, /getSpaceTimelineGoals[^]*?if \(!\(await canViewGoalsUser\(session\.user\.id\)\)\) return \{ canView: false, goals: \[\] \};/);
  assert.match(read("src/actions/goals.ts"), /getGoalOptions[^]*?if \(!\(await canViewGoalsUser\(session\.user\.id\)\)\) return \[\];/);
  // Ô chọn goal: không được xem → không hiện gì; panel epic / việc ẩn cả dòng Goal.
  assert.match(read("src/components/goals/link-epic-dialog.tsx"), /if \(access && !access\.canView\) return null;/);
  assert.match(read("src/components/spaces/epic-detail-panel.tsx"), /\{epic\.canViewGoals !== false && \(/);
  assert.match(read("src/components/spaces/work-item-detail-panel.tsx"), /item\.canViewGoals === false\) allFields = allFields\.filter\(\(f\) => f\.fieldKey !== "sys:goal"\)/);
  // Máy chủ không gửi tên goal của epic cho người không phải CEO.
  const epicActions = read("src/actions/epics.ts");
  assert.match(epicActions, /return canViewGoals \? rows : rows\.map\(\(row\) => \(\{ \.\.\.row, goal: null \}\)\);/);
  assert.match(epicActions, /return \{ \.\.\.epic, goal: canViewGoals \? epic\.goal : null, canViewGoals \};/);
  const workItems = read("src/actions/work-items.ts");
  assert.match(workItems, /goal: canViewGoals \? row\.goal : null,/);
  assert.match(workItems, /\{ \.\.\.item, goal: null, activities: item\.activities\.filter\(\(a\) => a\.field !== "goal"\) \}/);
  assert.match(read("src/actions/work-item-intake.ts"), /!canViewGoals && r\.parent\?\.goal \? \{ \.\.\.r, parent: \{ \.\.\.r\.parent, goal: null \} \}/);
});
