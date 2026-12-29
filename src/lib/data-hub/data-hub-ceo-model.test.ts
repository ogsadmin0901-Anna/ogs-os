import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isSystemCeo, SYSTEM_CEO_ONLY_PREFIXES, type SystemCeoCandidate } from "./data-hub-ceo-model";
import { hasPermission, type UserGrants } from "@/lib/rbac/permission-model";
import { v63GateAllows, v63RouteGate, type V63GateContext } from "@/lib/app-shell/v63-nav-model";
import { visibleAppNav } from "@/lib/app-shell/app-nav-model";
import { accountMenuItems } from "@/lib/app-shell/v63-frame-model";

// OGS-257 (Anna chốt 24/12 "Khóa chỉ CEO"): Hệ thống (/data-hub, mọi tab) + /module-map chỉ vai V6.3 CEO — Admin, quyền riêng, người chưa
// có vai V6.3, bot đều bị chặn ở máy chủ.

const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

interface Account {
  name: string;
  grants: UserGrants;
  human: boolean;
  agentOrMcp?: boolean;
}

const acc = (name: string, g: Partial<UserGrants>, extra: Partial<Account> = {}): Account => ({
  name,
  grants: { isAdmin: false, isSystem: false, keys: new Set(), v63Role: null, ...g },
  human: true,
  ...extra,
});

const CEO = acc("CEO V6.3", { v63Role: "ceo", keys: new Set(["datahub.view", "modulemap.view", "datahub.agent.manage"]) });
const ADMIN_CEO = acc("Admin có vai CEO", { isAdmin: true, v63Role: "ceo" });
const DENIED: Account[] = [
  acc("Admin hệ thống (không có vai CEO)", { isAdmin: true }),
  acc("Admin hệ thống có vai V6.3 khác", { isAdmin: true, v63Role: "mgr" }),
  acc("quyền riêng datahub.view", { keys: new Set(["datahub.view"]) }),
  acc("quyền riêng modulemap.view", { keys: new Set(["modulemap.view"]) }),
  acc("vai V6.3 khác có datahub.view", { v63Role: "fin", keys: new Set(["datahub.view", "modulemap.view"]) }),
  acc("vai gộp Tài chính & Nhân sự", { v63Role: "finppl", keys: new Set(["datahub.view"]) }),
  acc("vai đã bỏ Kinh doanh & Vận hành (OGS-272 — tính như Quản lý kinh doanh)", { v63Role: "salesops" }),
  acc("người chưa có vai V6.3", {}),
  acc("vai cũ CEO (role ceo, chưa có vai V6.3)", { keys: new Set(["datahub.view", "modulemap.view", "ceo.view"]) }),
  // Bot: getUserGrants trả v63Role = null cho enum SYSTEM — kể cả khi cột bị ghi tay; ở đây giả cột vẫn là "ceo" để chắc không lọt.
  acc("bot (tài khoản SYSTEM)", { isSystem: true, v63Role: "ceo" }, { human: false }),
  acc("bot có token agent", { v63Role: "ceo" }, { human: false }),
  acc("CEO nhưng gọi qua route agent / MCP", { v63Role: "ceo" }, { agentOrMcp: true }),
];

const candidate = (a: Account): SystemCeoCandidate => ({
  agentOrMcp: a.agentOrMcp ?? false,
  human: a.human,
  isSystem: a.grants.isSystem,
  v63Role: a.grants.v63Role,
});
const ctxOf = (a: Account): V63GateContext => ({
  isV63: a.grants.v63Role != null,
  has: (p) => hasPermission(a.grants, p),
  isCeo: isSystemCeo(candidate(a)),
});
const PATHS = ["/data-hub", "/data-hub?tab=agents&bot=b1", "/data-hub?tab=kpi", "/data-hub?tab=import", "/data-hub?tab=roles", "/data-hub?tab=spaces", "/module-map"];

test("AC1: CEO V6.3 (kể cả Admin có vai CEO) mở được /data-hub mọi tab và /module-map", () => {
  for (const a of [CEO, ADMIN_CEO]) {
    assert.equal(isSystemCeo(candidate(a)), true, a.name);
    for (const path of PATHS) {
      const gate = v63RouteGate(path);
      assert.deepEqual(gate, { kind: "ceo" }, path);
      assert.equal(v63GateAllows(gate!, ctxOf(a)), true, `${a.name} ${path}`);
    }
  }
});

test("AC2 / AC3: Admin, quyền riêng datahub.view / modulemap.view, người chưa có vai V6.3, bot → chặn mọi đường dẫn", () => {
  for (const a of DENIED) {
    assert.equal(isSystemCeo(candidate(a)), false, a.name);
    for (const path of PATHS) assert.equal(v63GateAllows(v63RouteGate(path)!, ctxOf(a)), false, `${a.name} ${path}`);
  }
  // Ngữ cảnh không truyền isCeo = không phải CEO.
  assert.equal(v63GateAllows({ kind: "ceo" }, { isV63: true, has: () => true }), false);
});

test("luật chỉ CEO đúng 3 khu (OGS-374: + Đã xoá), không lan sang trang khác hay cài đặt trong space", () => {
  assert.deepEqual([...SYSTEM_CEO_ONLY_PREFIXES], ["/data-hub", "/module-map", "/deleted"]);
  for (const path of ["/data-hubx", "/spaces/s1/settings", "/spaces/s1/settings/roles", "/finance", "/users"]) {
    assert.notDeepEqual(v63RouteGate(path), { kind: "ceo" }, path);
  }
});

test("AC4: menu cũ ẩn mục Hệ thống khi không phải CEO; menu Account chỉ CEO có Cài đặt công ty", () => {
  const base = { ceoView: true, financeView: true, commerceView: true, companyHubView: true, projectsView: true, hrView: true };
  for (const a of [CEO, ...DENIED]) {
    const keys = visibleAppNav({ ...base, dataHubView: isSystemCeo(candidate(a)) }).map((i) => i.key);
    assert.equal(keys.includes("data-hub"), a === CEO, a.name);
  }
  assert.ok(accountMenuItems("ceo").includes("company-settings"));
  for (const role of ["mgr", "staff", "fin", "ppl", "finppl", null] as const) {
    assert.equal(accountMenuItems(role).includes("company-settings"), false, String(role));
  }
});

test("nối dây máy chủ: mọi trang / loader / action của Hệ thống qua requireSystemCeo", () => {
  const access = read("src/lib/data-hub/data-hub-access.ts");
  // Không còn kiểm datahub.view (Admin đi tắt qua can()).
  assert.doesNotMatch(access, /DATA_HUB_VIEW_PERMISSION/);
  assert.match(access, /export async function requireDataHubView[^]*?await requireSystemCeo\(\)/);
  for (const fn of ["requireAgentControlManage", "requireDataHubCeo", "requireKpiManage"]) {
    assert.match(access, new RegExp(`export async function ${fn}[^]*?await requireDataHubView\\(\\)`), fn);
  }
  // Mọi action export của 3 file action gọi 1 hàm kiểm ở dòng đầu.
  for (const rel of ["src/actions/data-hub-agents.ts", "src/actions/data-hub-kpi.ts", "src/actions/data-hub-import.ts"]) {
    const src = read(rel);
    const fns = [...src.matchAll(/export async function (\w+)\([^\n]*\{\n([^\n]*)\n/g)];
    assert.ok(fns.length > 0, rel);
    for (const [, name, first] of fns) assert.match(first, /await require(DataHubView|DataHubCeo|AgentControlManage|KpiManage)\(\)/, `${rel} ${name}`);
  }
  // Loader: mỗi hàm export tự kiểm lại CEO ở dòng đầu.
  const loaders: Record<string, string[]> = {
    "src/lib/data-hub/agent-control-queries.ts": ["loadAgentList", "loadAgentOverview", "loadAgentCostLog", "loadPicOptions", "loadAgentDetail"],
    "src/lib/data-hub/kpi-queries.ts": ["loadKpiList", "loadKpiDetail"],
    "src/lib/spaces/space-config-server.ts": ["loadSystemSpaces"],
    "src/lib/rbac/v63-role-matrix-server.ts": ["loadV63RoleMatrix"],
    "src/lib/import/first-import-db.ts": ["loadFirstImport"],
  };
  for (const [rel, fns] of Object.entries(loaders)) {
    const src = read(rel);
    for (const fn of fns) assert.match(src, new RegExp(`export async function ${fn}\\([^\\n]*\\{\\n  await requireSystemCeo\\(\\);\\n`), `${rel} ${fn}`);
  }
  // Trang: không phải CEO → màn Không có quyền tại chỗ (không chuyển về Trang chủ).
  const page = read("src/app/(dashboard)/data-hub/page.tsx");
  assert.match(page, /err\.message === DATA_HUB_DENIED\) forbidden\(\);/);
  assert.doesNotMatch(page, /redirect\(|hasAnyPermission\(|SPACE_CONFIG_ADMIN_PERMISSION/);
  const moduleMap = read("src/app/(dashboard)/module-map/page.tsx");
  assert.match(moduleMap, /await requireSystemCeo\(\);/);
  assert.match(moduleMap, /if \(err instanceof ActionError\) forbidden\(\);/);
  assert.doesNotMatch(moduleMap, /requirePermissionOrForbidden/);
  // Luật đường dẫn kind "ceo" chạy cho MỌI người (trước nhánh bỏ qua người dùng cũ).
  const forbiddenSrc = read("src/lib/rbac/forbidden.ts");
  const ceoAt = forbiddenSrc.indexOf('if (gate.kind === "ceo") return v63GateAllows(gate, { isV63: false, has: () => false, isCeo: await isSystemCeoUser(userId) });');
  assert.ok(ceoAt > 0);
  assert.ok(ceoAt < forbiddenSrc.indexOf("if (!isV63 && !("), "kiểm CEO trước khi cho người dùng cũ qua");
  // Menu cũ dùng cùng luật CEO.
  assert.match(read("src/lib/app-shell/shell-nav-server.ts"), /dataHubView: systemCeo,/);
});

test("AC5: thao tác sửa cài đặt / thành viên space giữ quyền cũ (Admin vẫn sửa được từ trang Cài đặt trong space)", () => {
  const authz = read("src/lib/authz.ts");
  assert.doesNotMatch(authz, /requireSystemCeo|isSystemCeo/);
  assert.match(read("src/app/(dashboard)/spaces/[spaceId]/settings/layout.tsx"), /if \(!\(await isSpaceConfigAdmin\(session\)\)\) forbidden\(\);/);
});
