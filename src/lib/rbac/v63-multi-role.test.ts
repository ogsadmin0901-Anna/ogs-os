import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  V63_COMBINED_ROLES,
  V63_MSG,
  V63_ROLES,
  normalizeV63RoleSelection,
  parseV63Role,
  parseV63Roles,
  v63HasRole,
  v63RoleKey,
  v63RoleParts,
  v63RoleSyncPlan,
  v63RolesOfUser,
  v63UserRoleWhere,
  type V63Role,
} from "./v63-model";
import { DEFAULT_ROLE_GRANTS, type PermissionKey } from "./catalog";
import { hasPermission, mergePermissionKeys, type UserGrants } from "./permission-model";
import { ceoOnlyV63RoleBlock, CEO_ONLY_GRANT } from "./role-admin-model";
import {
  V63_NAV,
  V63_OVERVIEW,
  V63_ROLE_MENU,
  V63_ROLE_TABS,
  v63BottomTabs,
  v63GateAllows,
  v63Menu,
  v63RouteGate,
  type V63MenuItem,
} from "@/lib/app-shell/v63-nav-model";
import { accountMenuItems, attendanceTabAllowed, canOpenMyTeam, feedbackTabAllowed, ATTENDANCE_TABS } from "@/lib/app-shell/v63-frame-model";
import { approveLevelOf } from "@/lib/attendance/ot-model";
import { annexActorOf, annexCan } from "@/lib/annexes/annex-model";
import { canCreateClient } from "@/lib/crm/client-status-model";
import { clientsViewerOf } from "@/lib/crm/clients-screen-model";
import { canOpenManagerStaffHome } from "@/lib/home/manager-staff-home-model";
import { isSystemCeo } from "@/lib/data-hub/data-hub-ceo-model";
import { allowedAreas } from "@/lib/tasks/task-area-model";
import { isCustomerReadOnly, viewGroupsOf, workViewScopeOf } from "@/lib/tasks/work-view-model";
import {
  toggleV63Role,
  v63RoleFieldMode,
  v63RolesChanged,
  v63RolesFieldError,
  v63RolesToField,
} from "@/lib/users/v63-role-field-model";

// OGS-329 (Anna chốt 29/12): 1 tài khoản giữ nhiều vai V6.3 — quyền = hợp quyền mọi vai, ở cả giao diện lẫn máy chủ. Tài khoản 1 vai giữ
// nguyên quyền (so với cách tính cũ, chép lại ở đây làm mốc "trước khi sửa").

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");
const grantsOf = (roles: readonly V63Role[]): UserGrants => ({
  isAdmin: false,
  isSystem: false,
  keys: mergePermissionKeys(roles.flatMap((r) => DEFAULT_ROLE_GRANTS[v63RoleKey(r)] ?? []), []),
  v63Role: roles[0] ?? null,
  v63Roles: roles,
});
const hasOf = (roles: readonly V63Role[]) => {
  const g = grantsOf(roles);
  return (p: PermissionKey) => hasPermission(g, p);
};
const scopeOf = (roles: readonly V63Role[], teams: { teamId?: string | null; managed?: string[] } = {}) =>
  workViewScopeOf({
    userId: "u1",
    isAdmin: false,
    isBot: false,
    roleKeys: roles.map(v63RoleKey),
    teamId: teams.teamId ?? null,
    managedTeamIds: teams.managed ?? [],
  });

// Tài khoản của AC1–AC5: Tài chính & Nhân sự + Quản lý kinh doanh.
const SANG: V63Role[] = ["finppl", "mgr"];

// ---------- Mốc "trước khi sửa" (chép đúng cách tính 1 vai cũ) ----------

function legacyHasRole(raw: string, want: V63Role): boolean {
  const role = parseV63Role(raw);
  if (!role) return false;
  if (role === want) return true;
  if (want in V63_COMBINED_ROLES) return false;
  const parts: readonly string[] = role in V63_COMBINED_ROLES ? V63_COMBINED_ROLES[role as keyof typeof V63_COMBINED_ROLES] : [role];
  return parts.includes(want);
}

function legacyMenu(role: V63Role, has: (p: PermissionKey) => boolean): V63MenuItem[] {
  const out: V63MenuItem[] = [];
  V63_ROLE_MENU[role].forEach((keys, group) => {
    for (const key of keys) {
      const def = V63_NAV[key];
      if (def.goalsViewer || def.productsViewer || def.ceoRadarViewer) continue;
      if (def.anyOf.length > 0 && !def.anyOf.some(has)) continue;
      // OGS-384: mục cần link thay (General) bị ẩn khi không truyền link.
      if (def.needsHref) continue;
      out.push({ key, href: def.href, group, ...(def.action && { action: def.action }), overview: key === V63_OVERVIEW[role] });
    }
  });
  return out;
}

// ---------- Model: đọc / gộp danh sách vai ----------

test("parseV63Roles / v63RolesOfUser: vai chính đứng đầu, bỏ trùng / mã lạ, vai đã bỏ → vai thay thế; danh sách lệch → chỉ vai chính", () => {
  assert.deepEqual(parseV63Roles(["finppl", "mgr", "mgr", "lạ", "salesops"]), ["finppl", "mgr"]);
  assert.deepEqual(parseV63Roles("fin"), ["fin"]);
  assert.deepEqual(parseV63Roles(null), []);
  assert.deepEqual(v63RolesOfUser({ v63Role: "mgr", v63Roles: ["finppl", "mgr"] }), ["mgr", "finppl"]);
  assert.deepEqual(v63RolesOfUser({ v63Role: "finppl", v63Roles: ["finppl", "mgr"] }), ["finppl", "mgr"]);
  // Người dùng cũ: không có vai chính → [] dù danh sách có gì.
  assert.deepEqual(v63RolesOfUser({ v63Role: null, v63Roles: ["ceo"] }), []);
  // Chưa chạy file SQL điền danh sách / danh sách không chứa vai chính → như 1 vai trước đây.
  assert.deepEqual(v63RolesOfUser({ v63Role: "fin", v63Roles: [] }), ["fin"]);
  assert.deepEqual(v63RolesOfUser({ v63Role: "fin", v63Roles: ["ceo", "mgr"] }), ["fin"]);
  assert.deepEqual(v63RolesOfUser({ v63Role: "salesops" }), ["mgr"]);
});

test("v63HasRole / v63RoleParts với danh sách: có 1 vai tính là có X thì được (hợp quyền)", () => {
  assert.ok(v63HasRole(SANG, "fin") && v63HasRole(SANG, "ppl") && v63HasRole(SANG, "mgr") && v63HasRole(SANG, "finppl"));
  assert.equal(v63HasRole(SANG, "ceo"), false);
  assert.equal(v63HasRole(SANG, "staff"), false);
  assert.equal(v63HasRole([], "fin"), false);
  assert.deepEqual(v63RoleParts(SANG), ["fin", "ppl", "mgr"]);
  assert.deepEqual(v63RoleParts(["fin", "finppl"]), ["fin", "ppl"]);
});

test("AC6: 1 vai — v63HasRole như cũ cho mọi mã × mọi vai (cả mã đơn lẫn danh sách 1 phần tử)", () => {
  for (const raw of [...V63_ROLES, "salesops", "lạ"]) {
    for (const want of V63_ROLES) {
      assert.equal(v63HasRole(raw, want), legacyHasRole(raw, want), `${raw} → ${want}`);
      assert.equal(v63HasRole([raw], want), legacyHasRole(raw, want), `[${raw}] → ${want}`);
    }
  }
});

test("đồng bộ role khi lưu nhiều vai: đúng 1 role v63_* mỗi vai, gỡ role v63_* khác, role cũ không đụng", () => {
  assert.deepEqual(v63RoleSyncPlan(["operation", "v63_finppl"], SANG), { remove: [], add: ["v63_mgr"] });
  assert.deepEqual(v63RoleSyncPlan(["v63_finppl", "v63_mgr", "v63_salesops"], ["finppl"]), { remove: ["v63_mgr", "v63_salesops"], add: [] });
  assert.deepEqual(v63RoleSyncPlan(["v63_fin"], []), { remove: ["v63_fin"], add: [] });
  // 1 vai như cũ.
  assert.deepEqual(v63RoleSyncPlan(["operation", "v63_fin"], "finppl"), { remove: ["v63_fin"], add: ["v63_finppl"] });
});

test("AC8: danh sách gửi lên — rỗng → 'Chọn ít nhất 1 vai'; mã lạ / vai đã bỏ / không phải mảng → 'Vai trò không hợp lệ'; bỏ trùng", () => {
  assert.deepEqual(normalizeV63RoleSelection([]), { error: V63_MSG.rolesRequired });
  assert.equal(V63_MSG.rolesRequired, "Chọn ít nhất 1 vai");
  assert.deepEqual(normalizeV63RoleSelection(["salesops"]), { error: V63_MSG.invalidRole });
  assert.deepEqual(normalizeV63RoleSelection(["mgr", "x"]), { error: V63_MSG.invalidRole });
  assert.deepEqual(normalizeV63RoleSelection("mgr"), { error: V63_MSG.invalidRole });
  assert.deepEqual(normalizeV63RoleSelection(["finppl", "mgr", "finppl"]), { roles: ["finppl", "mgr"] });
});

test("truy vấn 'người có vai X' xét cả vai chính lẫn danh sách nhiều vai", () => {
  assert.deepEqual(v63UserRoleWhere("mgr"), { OR: [{ v63Role: { in: ["mgr", "salesops"] } }, { v63Roles: { hasSome: ["mgr", "salesops"] } }] });
  assert.deepEqual(v63UserRoleWhere("fin"), { OR: [{ v63Role: { in: ["fin", "finppl"] } }, { v63Roles: { hasSome: ["fin", "finppl"] } }] });
});

// ---------- AC6: tài khoản 1 vai không đổi ----------

test("AC6: 1 vai — menu, thanh dưới, menu Account, tab Chấm công / Góp ý, Team của tôi giống hệt trước khi sửa", () => {
  for (const role of V63_ROLES) {
    const has = hasOf([role]);
    assert.deepEqual(v63Menu([role], has), legacyMenu(role, has), `menu ${role}`);
    assert.deepEqual(v63Menu(role, has), legacyMenu(role, has), `menu ${role} (mã đơn)`);
    const links = { projects: "/p", clients: "/c" };
    const tabs = v63BottomTabs([role], has, links).map((t) => t.key);
    const legacyTabs = V63_ROLE_TABS[role].filter((k) => (k === "projects" ? has("projects.view") : k === "clients" ? has("clients.view") : k === "people" ? has("people.view") : true));
    assert.deepEqual(tabs, legacyTabs, `thanh dưới ${role}`);
    assert.deepEqual(accountMenuItems([role]), accountMenuItems(role), `menu Account ${role}`);
    assert.equal(canOpenMyTeam([role]), canOpenMyTeam(role));
    for (const tab of ATTENDANCE_TABS) assert.equal(attendanceTabAllowed(tab, [role]), attendanceTabAllowed(tab, role), `${role} ${tab}`);
    assert.equal(feedbackTabAllowed("admin", [role]), feedbackTabAllowed("admin", role));
  }
});

test("AC6: 1 vai — quyền màn Khách hàng, chỉ đọc hồ sơ khách (OGS-174), Không gian việc, nhóm vai như trước", () => {
  const expected: Record<V63Role, { create: boolean; readOnly: boolean }> = {
    ceo: { create: true, readOnly: false },
    mgr: { create: true, readOnly: false },
    staff: { create: false, readOnly: false },
    fin: { create: false, readOnly: true },
    ppl: { create: false, readOnly: false },
    finppl: { create: false, readOnly: true },
  };
  for (const role of V63_ROLES) {
    const scope = scopeOf([role]);
    assert.equal(canCreateClient(scope, false), expected[role].create, `tạo / sửa khách ${role}`);
    assert.equal(isCustomerReadOnly(scope), expected[role].readOnly, `chỉ đọc ${role}`);
  }
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["v63_fin"] }), ["finance"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["v63_finppl"] }), ["finance", "people"]);
  // Finance: hồ sơ khách chỉ xem trên màn Khách hàng (AC9 — OGS-174 vẫn đúng cho tài khoản 1 vai), không thêm Working link;
  // tab Công việc tạo / sửa việc khối FIN (Anna 29/12 — OGS-360).
  const fin = clientsViewerOf({ scope: scopeOf(["finppl"]), isBot: false, canSeeMoney: true, v63Role: ["finppl"] });
  assert.deepEqual(fin.can, {
    createClient: false,
    editClient: false,
    addContact: false,
    dragKanban: false,
    addLink: false,
    createTask: true,
    applyTemplate: true,
    editWork: true,
  });
  assert.deepEqual(fin.workAreas, ["FINANCE"]);
});

// ---------- AC2–AC5: Tài chính & Nhân sự + Quản lý kinh doanh ----------

test("AC2: nhóm vai = Tài chính + Nhân sự + Quản lý; tạo / sửa khách được, không còn chỉ đọc hồ sơ khách", () => {
  const scope = scopeOf(SANG, { teamId: "t1" });
  assert.equal(scope.kind, "limited");
  assert.deepEqual(scope.kind === "limited" ? scope.groups : [], ["finance", "people", "manager"]);
  assert.equal(canCreateClient(scope, false), true);
  assert.equal(isCustomerReadOnly(scope), false);
  const viewer = clientsViewerOf({ scope, isBot: false, canSeeMoney: true, v63Role: SANG });
  assert.ok(viewer.canManage && viewer.can.editClient && viewer.can.dragKanban && viewer.can.addContact);
  assert.ok(viewer.seesAllClients, "vẫn thấy mọi khách như Tài chính");
  assert.deepEqual(viewer.roleKeys, ["finppl", "mgr"]);
  // Không gian việc tạo được = gộp (Tài chính + Nhân sự + kinh doanh).
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: SANG.map(v63RoleKey) }), ["CLIENTS", "FINANCE", "PEOPLE", "INTERNAL", "GENERAL"]);
});

test("AC4: quyền gộp có finance.manage → Tải file ký + Cấp PRJ ở Phụ lục được; không duyệt CEO", () => {
  const has = hasOf(SANG);
  const actor = annexActorOf({ userId: "u1", ceoScope: false, isBot: false, financeView: has("finance.view"), financeManage: has("finance.manage") });
  assert.ok(annexCan(actor, "view"));
  // Tải file hai bên ký đi theo quyền "edit" (develop bỏ hành động "signed-file" riêng).
  assert.ok(annexCan(actor, "edit"));
  assert.ok(annexCan(actor, "issue-project"));
  assert.equal(annexCan(actor, "ceo-approve"), false);
  // Quyền của cả Quản lý kinh doanh (clients.edit, client.create) lẫn Tài chính (finance.manage, prj.issue) có trong tập gộp.
  for (const p of ["clients.edit", "client.create", "brand.create", "finance.manage", "people.view"] as PermissionKey[]) assert.ok(has(p), p);
});

test("AC5: menu có mục của cả 2 vai; mọi mục trong menu qua được luật đường dẫn (Quay lại không dẫn tới trang 403)", () => {
  const has = hasOf(SANG);
  const menu = v63Menu(SANG, has);
  const keys = menu.map((i) => i.key);
  for (const k of ["home", "tasks", "attendance", "clients", "finance", "people", "commerce", "company-hub", "chat", "notifications"]) {
    assert.ok(keys.includes(k as never), `thiếu ${k}: ${keys.join(", ")}`);
  }
  assert.equal(new Set(keys).size, keys.length, "không trùng mục");
  assert.equal(keys[0], "home");
  assert.equal(menu[0].overview, true);
  assert.equal(keys.includes("ceo-overview"), false);
  for (const item of menu) {
    if (!item.href) continue;
    const gate = v63RouteGate(item.href);
    if (gate && gate.kind === "perm") assert.ok(v63GateAllows(gate, { isV63: true, has }), `${item.href} bị chặn`);
  }
  // Thanh dưới tối đa 5 mục, Trang chủ đầu, Thông báo cuối.
  const tabs = v63BottomTabs(SANG, has, { projects: "/p", clients: "/c" }).map((t) => t.key);
  assert.ok(tabs.length <= 5 && tabs[0] === "home" && tabs[tabs.length - 1] === "notifications", tabs.join(","));
  assert.ok(tabs.includes("clients"));
  // Menu Account: mục của Quản lý (Team của tôi) + Nhân sự (Quản lý tài khoản nhân viên); Team của tôi mở được.
  const account = accountMenuItems(SANG);
  assert.ok(account.includes("my-team") && account.includes("staff-accounts") && !account.includes("company-settings"));
  assert.equal(canOpenMyTeam(SANG), true);
  // Trang chủ W02 mở được (có vai Quản lý); Cài đặt công ty (chỉ CEO) vẫn không.
  assert.equal(canOpenManagerStaffHome({ isAdmin: false, isSystem: false, v63Role: SANG, scope: scopeOf(SANG) }), true);
  assert.equal(isSystemCeo({ agentOrMcp: false, human: true, isSystem: false, v63Role: SANG }), false);
  // OGS-443: General ngay dưới Vận hành thương mại.
  const withGen = v63Menu(SANG, has, { general: "/spaces/gen" }).map((i) => i.key);
  assert.equal(withGen[withGen.indexOf("commerce") + 1], "general");
});

test("OGS-443: CEO giữ thêm Quản lý kinh doanh — menu không có Trang chủ (kể cả vai CEO đứng sau); trang /overview/home vẫn mở được", () => {
  for (const roles of [["ceo", "mgr"], ["mgr", "ceo"]] as V63Role[][]) {
    const has = hasOf(roles);
    const menu = v63Menu(roles, has, { general: "/spaces/gen" }, { ceoRadarViewer: true });
    const keys = menu.map((i) => i.key);
    assert.ok(!keys.includes("home"), roles.join("+"));
    assert.deepEqual(menu.filter((i) => i.overview).map((i) => i.key), ["ceo-overview"], roles.join("+"));
    assert.ok(keys.includes("commerce"), roles.join("+"));
    assert.equal(keys[keys.indexOf("commerce") + 1], "general", roles.join("+"));
    // Không đổi quyền: trang Trang chủ (W02) vẫn mở được bằng đường dẫn; thanh dưới vẫn có nút mở menu chính.
    assert.equal(canOpenManagerStaffHome({ isAdmin: false, isSystem: false, v63Role: roles, scope: scopeOf(roles) }), true);
    assert.equal(v63RouteGate("/overview/home"), null);
    assert.equal(v63BottomTabs(roles, has, { projects: "/p", clients: "/c" })[0].key, "home");
  }
  // Không có vai CEO → vẫn có Trang chủ.
  assert.ok(v63Menu(["mgr", "fin"], hasOf(["mgr", "fin"])).some((i) => i.key === "home"));
});

test("OT: duyệt theo cấp của vai đứng trước (vai chính trước); 1 vai như cũ", () => {
  const has = (p: PermissionKey) => p === "ot.approve";
  assert.equal(approveLevelOf({ role: SANG, has }), "hr");
  assert.equal(approveLevelOf({ role: ["mgr", "finppl"], has }), "mgr");
  assert.equal(approveLevelOf({ role: "finppl", has }), "hr");
  assert.equal(approveLevelOf({ role: ["mgr"], has }), "mgr");
  assert.equal(approveLevelOf({ role: [], has }), null);
});

// ---------- AC7: chỉ CEO gán / gỡ CEO ----------

test("AC7: không phải CEO thêm / gỡ vai CEO trong danh sách → bị chặn; đổi vai khác được; CEO làm được hết", () => {
  assert.equal(ceoOnlyV63RoleBlock(false, ["fin"], ["fin", "ceo"]), CEO_ONLY_GRANT);
  assert.equal(ceoOnlyV63RoleBlock(false, ["ceo", "fin"], ["fin"]), CEO_ONLY_GRANT);
  assert.equal(ceoOnlyV63RoleBlock(false, [], ["ceo"]), CEO_ONLY_GRANT);
  assert.equal(ceoOnlyV63RoleBlock(false, ["finppl"], ["finppl", "mgr"]), null);
  assert.equal(ceoOnlyV63RoleBlock(true, ["fin"], ["ceo", "fin"]), null);
  // 1 mã như cũ.
  assert.equal(ceoOnlyV63RoleBlock(false, "mgr", "ceo"), CEO_ONLY_GRANT);
  assert.equal(ceoOnlyV63RoleBlock(false, "ceo", "ceo"), null);
  assert.equal(ceoOnlyV63RoleBlock(false, null, "fin"), null);
});

test("AC7 + AC8 máy chủ: action lưu danh sách kiểm người làm, ít nhất 1 vai, luật CEO rồi mới ghi; API nhận { roles }", () => {
  const src = read("src/actions/v63-access.ts");
  const start = src.indexOf("export async function setUserV63Roles(");
  const body = src.slice(start, src.indexOf("\n}\n", start));
  const order = ["assertV63RoleEditor(", "normalizeV63RoleSelection(", "assertCeoV63Change(", "core.setV63Roles("].map((s) => body.indexOf(s));
  assert.ok(order.every((i) => i > 0), order.join(","));
  assert.deepEqual([...order].sort((a, b) => a - b), order, "đúng thứ tự kiểm");
  // CEO cuối cùng: gỡ CEO khỏi danh sách vẫn bị chặn khi không còn CEO nào khác.
  assert.match(src, /const losesCeo = current\.includes\(V63_CEO_ROLE\) && !next\.includes\(V63_CEO_ROLE\);/);
  assert.match(read("src/app/api/users/[id]/v63-role/route.ts"), /if \("roles" in body\) return setUserV63Roles\(id, body\.roles\);/);
});

test("AC1: hàm ghi lưu cả 2 cột (vai chính + danh sách), đồng bộ role, ghi audit_log giá trị cũ và mới trong cùng giao dịch", () => {
  const src = read("src/lib/rbac/v63-admin.ts");
  const start = src.indexOf("export async function setV63Roles(");
  const body = src.slice(start, src.indexOf("\n}\n", start));
  assert.match(body, /data: \{ v63Role: primary, v63Roles: roles \}/);
  assert.match(body, /before: \{ v63Role: user\.v63Role, v63Roles: oldRoles \}/);
  assert.match(body, /after: \{ v63Role: primary, v63Roles: roles \}/);
  assert.match(body, /v63RoleSyncPlan\(/);
  assert.match(body, /ensureGeneralSpaceMember\(tx, user\.id\)/);
  // Hàm 1 vai cũ đi qua hàm mới.
  assert.match(src, /return setV63Roles\(db, \{ actorId: input\.actorId, userId: input\.userId, roles: input\.role === null \? \[\] : \[input\.role\] \}\);/);
  // Quyền đọc lại mỗi request từ cả 2 cột (hàm gộp dùng chung).
  assert.match(read("src/lib/rbac/can.ts"), /v63Roles: isSystem \? \[\] : v63RolesOfUser\(user\)/);
});

// ---------- Ô Vai trò (giao diện) ----------

test("ô Vai trò chọn nhiều: tick nối cuối (vai tick đầu = vai chính), bỏ tick giữ thứ tự, bỏ hết → lỗi, so thay đổi kể cả thứ tự", () => {
  assert.deepEqual(toggleV63Role(["finppl"], "mgr"), ["finppl", "mgr"]);
  assert.deepEqual(toggleV63Role(["finppl", "mgr"], "finppl"), ["mgr"]);
  assert.equal(v63RolesFieldError([]), "Chọn ít nhất 1 vai");
  assert.equal(v63RolesFieldError(["mgr"]), null);
  assert.equal(v63RolesChanged(["finppl"], ["finppl", "mgr"]), true);
  assert.equal(v63RolesChanged(["finppl", "mgr"], ["mgr", "finppl"]), true);
  assert.equal(v63RolesChanged(["finppl", "mgr"], ["finppl", "mgr"]), false);
  assert.deepEqual(v63RolesToField({ v63Role: "finppl", v63Roles: ["finppl", "mgr"] }), ["finppl", "mgr"]);
  assert.deepEqual(v63RolesToField({ v63Role: null }), []);
  // Người đang giữ CEO (trong danh sách) mà người làm không phải CEO → chỉ xem.
  const base = { canEdit: true, actorIsCeo: false, targetAccountRole: "DEV" };
  assert.equal(v63RoleFieldMode({ ...base, targetV63Role: ["fin", "ceo"] }), "ceoLocked");
  assert.equal(v63RoleFieldMode({ ...base, targetV63Role: SANG }), "edit");
});

test("AC10: ô Vai trò là danh sách tick dễ bấm trên điện thoại (≥ 44px), báo lỗi tại chỗ, nút Lưu khoá khi đang lưu", () => {
  const src = read("src/components/users/user-management.tsx");
  assert.match(src, /type="checkbox"/);
  assert.match(src, /min-h-11/);
  assert.match(src, /setV63Error\(t\("v63RolesRequired"\)\)/);
  assert.match(src, /await setUserV63Roles\(editingUser\.id, selectedV63\)/);
  assert.match(src, /type="submit"\s+disabled=\{loading\}/);
  const vi = JSON.parse(read("messages/vi.json"));
  const en = JSON.parse(read("messages/en.json"));
  for (const k of ["v63RolesHint", "v63RolePrimary", "v63RolesRequired"]) {
    assert.ok(vi.components.users.userManagement[k] && en.components.users.userManagement[k], k);
  }
  assert.equal(vi.serverErrors.chonItNhatMotVai, "Chọn ít nhất 1 vai");
  assert.match(read("src/i18n/server-error-sources.ts"), /chonItNhatMotVai: "Chọn ít nhất 1 vai"/);
});

// ---------- Dữ liệu ----------

test("schema + file SQL: cột v63_roles (mảng), điền dữ liệu cũ chạy lại không trùng, CHECK mã hợp lệ / bot không vai, không BEGIN / COMMIT", () => {
  assert.match(read("prisma/schema.prisma"), /v63Roles\s+String\[\]\s+@default\(\[\]\) @map\("v63_roles"\) @db\.VarChar\(10\)/);
  const sql = read("prisma/sql/2026-12-29-ogs329-v63-roles-list.sql");
  const code = sql.replace(/--[^\n]*/g, "");
  assert.match(code, /ADD COLUMN IF NOT EXISTS "v63_roles" VARCHAR\(10\)\[\] DEFAULT ARRAY\[\]::VARCHAR\(10\)\[\]/);
  assert.match(code, /SET "v63_roles" = ARRAY\["v63_role"\]::VARCHAR\(10\)\[\]/);
  assert.match(code, /cardinality\(COALESCE\("v63_roles", ARRAY\[\]::VARCHAR\(10\)\[\]\)\) = 0/, "chỉ điền dòng còn trống → chạy lại không trùng");
  assert.match(code, /DROP CONSTRAINT IF EXISTS "user_v63_roles_chk"/);
  assert.match(code, /"role"::text <> 'SYSTEM'/);
  for (const r of [...V63_ROLES, "salesops"]) assert.ok(code.includes(`'${r}'`), r);
  assert.doesNotMatch(code, /\bBEGIN\s*;|\bCOMMIT\b|^\\/m);
  assert.doesNotMatch(code, /DELETE FROM|DROP COLUMN/);
});

test("mục chỉ xem trước (npm run data:v63) khớp đúng điều kiện câu UPDATE của file SQL", async () => {
  const { OGS329_CONVERSIONS, OGS329_SQL_FILE, OGS329_UPDATE_WHERE } = await import("@/lib/import/data-fix-ogs329");
  const { DATA_FIX_CONVERSIONS } = await import("@/lib/import/data-fix-conversions");
  const code = read(OGS329_SQL_FILE).replace(/--[^\n]*/g, "");
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  assert.ok(norm(code).includes(norm(`WHERE ${OGS329_UPDATE_WHERE.replace(" AND ", "\n   AND ")}`)), "điều kiện giống file SQL");
  assert.equal(OGS329_CONVERSIONS.length, 1);
  const c = OGS329_CONVERSIONS[0];
  assert.ok(c.previewOnly && c.sqlFile === OGS329_SQL_FILE && c.proposalSqlBeforePush);
  assert.ok(DATA_FIX_CONVERSIONS.includes(c));
  assert.match(c.proposalSql, /u\."v63_role" IS NOT NULL AND cardinality\(COALESCE\(u\."v63_roles"/);
  for (const q of [c.proposalSql, c.proposalSqlBeforePush ?? ""]) {
    assert.match(q, /^\s*SELECT/);
    assert.doesNotMatch(q, /\b(UPDATE|DELETE|INSERT)\b/);
    for (const col of ['AS "id"', 'AS "code"', 'AS "old"', 'AS "new"', 'AS "note"']) assert.ok(q.includes(col), col);
  }
});
