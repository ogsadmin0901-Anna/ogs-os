import { test } from "node:test";
import assert from "node:assert/strict";
import { V63_MGR_EXTRA_GRANTS, V63_ROLE_GRANTS, type PermissionKey } from "@/lib/rbac/catalog";
import { hasPermission, type UserGrants } from "@/lib/rbac/permission-model";
import { parseV63Role, V63_BASE_ROLES, V63_ROLES, v63RoleKey, type V63BaseRole, type V63Role } from "@/lib/rbac/v63-model";
import { MY_WORK_HREF } from "@/lib/app-shell/app-nav-model";
import {
  activeV63NavKey,
  activeV63Tab,
  isClientsPath,
  v63BottomTabs,
  v63GateAllows,
  v63Menu,
  v63RouteGate,
  V63_HREF,
  V63_NAV,
  V63_OVERVIEW,
  V63_ROLE_MENU,
  V63_ROLE_TABS,
  type V63GateContext,
  type V63NavKey,
} from "./v63-nav-model";

// OGS-166 AC1 / AC2 / AC3 / AC7: menu trái, thanh dưới, tab Home theo vai trò và chặn link ngoài quyền.

const grantsOf = (role: V63Role, extra: PermissionKey[] = []): UserGrants => ({
  isAdmin: false,
  isSystem: false,
  // OGS-272: Quản lý kinh doanh có thêm Vận hành thương mại (V63_MGR_EXTRA_GRANTS).
  keys: new Set([...V63_ROLE_GRANTS[v63RoleKey(role)], ...(role === "mgr" ? V63_MGR_EXTRA_GRANTS : []), ...extra]),
  v63Role: role,
});
const hasOf = (role: V63Role) => (perm: PermissionKey) => hasPermission(grantsOf(role), perm);

/** Bảng mục 7 của spec (dấu · = nhóm). OGS-294: bỏ mục Lịch (tab "Lịch" trong Công việc). */
const SPEC_MENU: Record<V63Role, V63NavKey[][]> = {
  ceo: [
    ["ceo-overview"],
    ["tasks", "attendance"],
    // OGS-186: bỏ Commercial Operations.
    // OGS-214: "Hệ thống" chuyển vào menu Account (Cài đặt công ty).
    ["clients", "finance", "people"],
    // OGS-183: bỏ Bản đồ module khỏi menu CEO (thành tab "Quyền theo vai trò" của trang Hệ thống). OGS-214: bỏ "Gửi góp ý" (vào Account).
    ["company-hub", "chat", "notifications"],
  ],
  // OGS-272: + Vận hành thương mại sau Khách hàng (gộp vai Kinh doanh & Vận hành).
  mgr: [["home"], ["tasks", "attendance"], ["clients", "commerce"], ["company-hub", "chat", "notifications"]],
  staff: [["home"], ["tasks", "attendance"], ["clients"], ["company-hub", "chat", "notifications"]],
  fin: [["finance-home"], ["tasks", "attendance"], ["finance", "clients"], ["company-hub", "chat", "notifications"]],
  ppl: [["people-home"], ["tasks", "attendance"], ["people"], ["company-hub", "chat", "notifications"]],
  // OGS-226: vai gộp Tài chính & Nhân sự = menu CEO bỏ Tổng quan CEO (không dòng Trang chủ).
  finppl: [["tasks", "attendance"], ["clients", "finance", "people"], ["company-hub", "chat", "notifications"]],
};

/** OGS-337: CEO V6.3 với quyền mặc định có khoá ceo.radar → được vào CEO Command Center (cờ do máy chủ tính — canUseCeoRadarUser). */
const ctxOfRole = (role: V63Role) => ({ ceoRadarViewer: role === "ceo" });

test("AC1: menu trái của từng vai trò đúng bảng mục 7 (thứ tự + nhóm) với quyền mặc định của vai trò", () => {
  for (const role of V63_ROLES) {
    const menu = v63Menu(role, hasOf(role), {}, ctxOfRole(role));
    const groups: V63NavKey[][] = [];
    for (const item of menu) (groups[item.group] ??= []).push(item.key);
    assert.deepEqual(groups, SPEC_MENU[role], role);
  }
});

test("AC2: dòng đầu là trang tổng quan của vai trò (W01 / W02 / W34 / W35), chỉ 1 dòng tổng quan", () => {
  const expected: Record<V63BaseRole, [V63NavKey, string]> = {
    // OGS-188: CEO Overview trỏ trang thật /ceo (trang tạm đã bỏ).
    ceo: ["ceo-overview", "/ceo"],
    mgr: ["home", "/overview/home"],
    staff: ["home", "/overview/home"],
    fin: ["finance-home", "/overview/finance"],
    ppl: ["people-home", "/overview/people"],
  };
  for (const role of V63_BASE_ROLES) {
    const menu = v63Menu(role, hasOf(role), {}, ctxOfRole(role));
    assert.equal(menu[0].key, expected[role][0], role);
    assert.equal(menu[0].href, expected[role][1], role);
    assert.equal(menu[0].overview, true);
    assert.equal(menu.filter((i) => i.overview).length, 1);
    assert.equal(V63_OVERVIEW[role], expected[role][0]);
  }
});

test("AC1: thanh dưới 5 mục đúng vai trò; mục đầu là nút mở menu chính", () => {
  const links = { projects: "/projects", clients: "/spaces/s1/customers" };
  const keys = (role: V63Role) => v63BottomTabs(role, hasOf(role), links).map((t) => t.key);
  assert.deepEqual(keys("ceo"), ["home", "tasks", "projects", "clients", "notifications"]);
  // OGS-294: không còn Lịch — chỗ của Lịch là Dự án (người có Xem Dự án), không có quyền thì còn 4 mục.
  for (const role of V63_ROLES) {
    const expected = V63_ROLE_TABS[role].filter((k) => k !== "projects" || hasOf(role)("projects.view"));
    assert.deepEqual(keys(role), expected, role);
    assert.ok(!(keys(role) as string[]).includes("calendar"), role);
  }
  const ceo = v63BottomTabs("ceo", hasOf("ceo"), links);
  assert.equal(ceo[0].href, null);
  assert.equal(ceo[1].href, MY_WORK_HREF);
  assert.equal(ceo[3].href, "/spaces/s1/customers");
});

test("OGS-294 AC1 / AC2: không vai nào còn Lịch ở menu trái / thanh dưới; thanh dưới có Dự án khi có Xem Dự án, không có thì 4 mục", () => {
  const links = { projects: "/projects", clients: "/spaces/s1/customers" };
  for (const role of V63_ROLES) {
    assert.ok(!(v63Menu(role, () => true).map((i) => i.key) as string[]).includes("calendar"), role);
    assert.ok(!(V63_ROLE_MENU[role].flat() as string[]).includes("calendar"), role);
    assert.ok(!(V63_ROLE_TABS[role] as readonly string[]).includes("calendar"), role);
    const all = v63BottomTabs(role, () => true, links).map((t) => t.key);
    assert.equal(all.length, 5, role);
    assert.ok(all.includes("projects"), role);
    const noProjects = v63BottomTabs(role, (p) => p !== "projects.view", links).map((t) => t.key);
    assert.equal(noProjects.length, 4, role);
    assert.ok(!noProjects.includes("projects"), role);
  }
  assert.ok(!Object.keys(V63_NAV).includes("calendar"));
  // Vai Nhân sự: Trang chủ · Việc · Nhân sự · Dự án · Thông báo (Dự án thay chỗ Lịch).
  assert.deepEqual(
    v63BottomTabs("ppl", () => true, links).map((t) => t.key),
    ["home", "tasks", "people", "projects", "notifications"],
  );
});

test("OGS-416 AC1: mục People (menu trái + thanh dưới) mở khung People /hr; mọi tab sáng mục People; Trang chủ People giữ nguyên", () => {
  const links = { projects: "/projects", clients: "/crm" };
  for (const role of ["ceo", "ppl", "finppl"] as const) {
    assert.equal(v63Menu(role, hasOf(role)).find((i) => i.key === "people")?.href, "/hr", role);
  }
  assert.equal(v63BottomTabs("ppl", () => true, links).find((t) => t.key === "people")?.href, "/hr");
  // Mục khác không đổi: Trang chủ People vẫn ở /overview/people.
  assert.equal(v63Menu("ppl", hasOf("ppl"))[0].href, "/overview/people");
  for (const path of ["/hr", "/hr/overview", "/hr/work", "/hr/employees", "/hr/org", "/hr/accounts", "/hr/salary", "/hr/attendance", "/hr/files"]) {
    assert.equal(activeV63NavKey(path, "", []), "people", path);
  }
  assert.equal(activeV63NavKey("/overview/people", "", []), "people-home");
  // Trang mới dưới /hr cũng qua luật đường dẫn people.view (vai V6.3).
  assert.deepEqual(v63RouteGate("/hr/overview"), { kind: "perm", anyOf: ["people.view"], scope: "v63" });
  assert.deepEqual(v63RouteGate("/hr/work"), { kind: "perm", anyOf: ["people.view"], scope: "v63" });
});

test("menu: mục thiếu quyền (vd quyền bị thu) bị bỏ; Clients dùng link space CRM layout truyền vào", () => {
  const menu = v63Menu("staff", (p) => p !== "clients.view", { clients: "/spaces/x/customers" });
  assert.ok(!menu.some((i) => i.key === "clients"));
  const withClients = v63Menu("staff", hasOf("staff"), { clients: "/spaces/x/customers" });
  assert.equal(withClients.find((i) => i.key === "clients")?.href, "/spaces/x/customers");
});

test("OGS-214 AC2: không vai nào còn Gửi góp ý ở menu trái; CEO không còn Hệ thống; Chấm công & OT vẫn ở menu trái", () => {
  for (const role of V63_ROLES) {
    const keys = v63Menu(role, hasOf(role)).map((i) => i.key);
    assert.ok(!keys.includes("feedback"), role);
    assert.ok(keys.includes("attendance"), role);
  }
  assert.ok(!v63Menu("ceo", hasOf("ceo")).some((i) => i.key === "data-hub"));
});

test("People không thấy Clients ở menu / thanh dưới; Commercial Manager / Staff không thấy Finance, Hệ thống, People", () => {
  const ppl = v63Menu("ppl", hasOf("ppl")).map((i) => i.key);
  assert.ok(!ppl.includes("clients"));
  for (const role of ["mgr", "staff"] as const) {
    const keys = v63Menu(role, hasOf(role)).map((i) => i.key);
    for (const k of ["finance", "finance-home", "data-hub", "people"] as const) assert.ok(!keys.includes(k), `${role} ${k}`);
  }
});

test("OGS-186 AC3: không vai trò nào còn mục Commercial Operations trong menu", () => {
  for (const role of V63_ROLES) {
    const all = V63_ROLE_MENU[role].flat() as string[];
    assert.ok(!all.includes("commercial-ops"), role);
    // Kể cả khi người xem có mọi quyền (Admin).
    assert.ok(!v63Menu(role, () => true).some((i) => (i.key as string) === "commercial-ops"), role);
  }
  assert.ok(!Object.keys(V63_NAV).includes("commercial-ops"));
});

test("mục đang mở: mọi trang /calendar → Công việc (OGS-294), Clients theo space CRM, People = khu /hr, trang tổng quan", () => {
  const spaces = [
    { id: "crm1", name: "Clients", type: "CRM" },
    { id: "dev1", name: "Dev", type: "SCRUM" },
  ];
  assert.equal(activeV63NavKey("/calendar", "view=tasks", spaces), "tasks");
  // OGS-294: tab Lịch (Tháng / Tuần), link cũ Board / Việc và các màn cũ chỉ mở bằng link đều sáng Công việc.
  for (const search of ["", "view=calendar", "view=week", "view=board", "view=items", "date=2026-12-01", "view=hours", "view=work-week", "view=team", "view=product", "view=waiting", "view=live"]) {
    assert.equal(activeV63NavKey("/calendar", search, spaces), "tasks", search);
  }
  assert.equal(activeV63NavKey("/spaces/crm1/pipeline", "", spaces), "clients");
  assert.equal(activeV63NavKey("/spaces/dev1/backlog", "", spaces), null);
  assert.equal(activeV63NavKey("/spaces/zz/customers/abc", "", []), "clients");
  assert.equal(activeV63NavKey("/hr/employees", "", spaces), "people");
  assert.equal(activeV63NavKey("/overview/finance", "", spaces), "finance-home");
  assert.equal(activeV63NavKey("/finance", "tab=invoices", spaces), "finance");
  // OGS-226 v2: Mục tiêu / Sản phẩm / Vận hành thương mại có mục riêng (OGS-272: Vận hành thương mại ở menu Quản lý kinh doanh); trang
  // ngoài menu (Hồ sơ) → null.
  assert.equal(activeV63NavKey("/goals", "", spaces), "goals");
  assert.equal(activeV63NavKey("/goals/g1", "", spaces), "goals");
  assert.equal(activeV63NavKey("/products/p1", "", spaces), "products");
  assert.equal(activeV63NavKey("/commerce", "", spaces), "commerce");
  assert.equal(activeV63NavKey("/commercial-ops", "", spaces), null);
  assert.equal(activeV63NavKey("/profile", "", spaces), null);
  // OGS-183: link cũ Bản đồ module và tab Quyền theo vai trò sáng mục Hệ thống.
  assert.equal(activeV63NavKey("/module-map", "", spaces), "data-hub");
  assert.equal(activeV63NavKey("/data-hub", "tab=roles", spaces), "data-hub");
});

test("thanh dưới sáng: menu mở → Trang chủ; Khách hàng chỉ ở danh sách / hồ sơ khách; trang ngoài thanh → Trang chủ", () => {
  const spaces = [{ id: "crm1", name: "Clients", type: "CRM" }];
  const tabs = v63BottomTabs("mgr", hasOf("mgr"), { projects: "/projects", clients: "/spaces/crm1/customers" });
  assert.equal(activeV63Tab(tabs, "/calendar", "view=tasks", spaces, false, false), "tasks");
  assert.equal(activeV63Tab(tabs, "/calendar", "view=tasks", spaces, false, true), "home");
  // OGS-294: tab Lịch của Công việc sáng mục Việc ở thanh dưới.
  assert.equal(activeV63Tab(tabs, "/calendar", "", spaces, false, false), "tasks");
  assert.equal(activeV63Tab(tabs, "/calendar", "view=week&date=2026-12-01", spaces, false, false), "tasks");
  assert.equal(activeV63Tab(tabs, "/spaces/crm1/customers/c1", "", spaces, false, false), "clients");
  assert.equal(activeV63Tab(tabs, "/spaces/crm1/pipeline", "", spaces, false, false), "home");
  assert.equal(activeV63Tab(tabs, "/notifications", "", spaces, false, false), "notifications");
  assert.equal(activeV63Tab(tabs, "/goals", "", spaces, false, false), "home");
  const ceoTabs = v63BottomTabs("ceo", hasOf("ceo"), { projects: "/projects", clients: "/crm" });
  assert.equal(activeV63Tab(ceoTabs, "/spaces/dev1/backlog", "", spaces, true, false), "projects");
});

// ---------- Chặn link ngoài quyền ----------

const ctxOf = (role: V63Role | null, extra: Partial<V63GateContext> = {}): V63GateContext => ({
  isV63: role !== null,
  has: role ? hasOf(role) : () => false,
  isCeo: role === "ceo",
  ...extra,
});
const allows = (path: string, ctx: V63GateContext) => {
  const gate = v63RouteGate(path);
  return gate === null || v63GateAllows(gate, ctx);
};

test("AC3: Commercial Staff mở thẳng /finance…, Kho dữ liệu, trang tạm ngoài quyền, hồ sơ khu People → bị chặn", () => {
  const staff = ctxOf("staff");
  for (const path of ["/finance", "/finance?tab=invoices", "/finance/contracts/abc", "/data-hub", "/data-hub?tab=kpi&kpi=k1", "/module-map", "/overview/finance", "/ceo", "/commerce", "/all-work/x1", "/projects", "/users", "/roles"]) {
    assert.equal(allows(path, staff), false, path);
  }
  // Hồ sơ người khác ở khu People: chặn; hồ sơ của chính mình: mở được (như /profile).
  assert.equal(allows("/hr/employees/e1", staff), false);
  assert.equal(allows("/hr/employees/e1", ctxOf("staff", { selfEmployee: true })), true);
  // Space không tồn tại = cùng màn Không có quyền (không lộ bản ghi nào có thật); space Dự án thiếu projects.view: chặn.
  assert.equal(allows("/spaces/ghost/backlog", ctxOf("staff", { spaceType: null })), false);
  assert.equal(allows("/spaces/dev1/backlog", ctxOf("staff", { spaceType: "SCRUM" })), false);
  assert.equal(allows("/spaces/crm1/customers/c1", ctxOf("staff", { spaceType: "CRM" })), true);
});

test("vai trò được mở đúng khu của mình", () => {
  for (const path of ["/finance", "/overview/finance", "/crm"]) assert.equal(allows(path, ctxOf("fin")), true, path);
  // OGS-186 AC2: Commercial Manager / Staff mở link Finance (trang, chi tiết, Trang chủ Finance) → Không có quyền.
  for (const role of ["mgr", "staff"] as const) {
    for (const path of ["/finance", "/finance?tab=pnl", "/finance/invoices/i1", "/finance/annexes/a1", "/overview/finance"]) assert.equal(allows(path, ctxOf(role)), false, `${role} ${path}`);
  }
  for (const path of ["/data-hub", "/module-map", "/finance", "/hr/employees", "/projects", "/ceo", "/ceo?tab=attendance"]) assert.equal(allows(path, ctxOf("ceo")), true, path);
  for (const path of ["/hr/employees", "/hr/org", "/overview/people", "/company-hub"]) assert.equal(allows(path, ctxOf("ppl")), true, path);
  assert.equal(allows("/crm", ctxOf("ppl")), false);
  assert.equal(allows("/spaces/crm1/customers", ctxOf("ppl", { spaceType: "CRM" })), false);
  // Trang chung: không chặn theo đường dẫn.
  for (const path of ["/calendar", "/chat", "/notifications", "/overview/home", "/attendance", "/profile"]) assert.equal(allows(path, ctxOf("ppl")), true, path);
});

test("AC7: người chưa có vai trò V6.3 không bị chặn mới ở trang có sẵn (trang tự kiểm như cũ); trang tạm V6.3 vẫn kiểm quyền", () => {
  const legacy = ctxOf(null);
  for (const path of ["/hr/employees/e1", "/crm", "/projects", "/ceo", "/users"]) assert.equal(allows(path, legacy), true, path);
  // OGS-201: /finance chặn cả người dùng cũ thiếu quyền Finance (vd HR cũ) — có finance.view thì qua.
  for (const path of ["/finance", "/finance?tab=revenue&sub=contracts", "/finance/contracts/c1"]) assert.equal(allows(path, legacy), false, path);
  const legacyFinance: V63GateContext = { isV63: false, has: (p) => p === "finance.view" };
  assert.equal(allows("/finance", legacyFinance), true);
  assert.equal(allows("/spaces/ghost", ctxOf(null, { spaceType: null })), true);
  for (const path of ["/module-map", "/data-hub", "/commercial-ops", "/overview/people"]) assert.equal(allows(path, legacy), false, path);
  // Admin hệ thống (has = mọi khoá thường) mở được trang tạm; OGS-257: Cài đặt công ty (/data-hub, /module-map) chỉ CEO V6.3 — Admin bị chặn.
  const admin: V63GateContext = { isV63: false, has: (p) => hasPermission({ isAdmin: true, isSystem: false, keys: new Set() }, p) };
  for (const path of ["/ceo", "/commercial-ops"]) assert.equal(allows(path, admin), true, path);
  for (const path of ["/data-hub", "/data-hub?tab=spaces", "/module-map"]) assert.equal(allows(path, admin), false, path);
});

test("trang tạm kiểm đúng quyền của mục menu (cùng 1 khoá ở menu và ở máy chủ)", () => {
  for (const def of Object.values(V63_NAV)) {
    if (!def.placeholder || !def.href || def.anyOf.length === 0) continue;
    const gate = v63RouteGate(def.href);
    assert.ok(gate && gate.kind === "perm" && gate.scope === "all", def.key);
    assert.deepEqual([...gate.anyOf], [...def.anyOf], def.key);
  }
});

test("OGS-188 / OGS-337 AC3: Tổng quan CEO mở /ceo; mục menu chỉ hiện khi được vào CEO Command Center (CEO V6.3 + ceo.radar); Manager, Staff, Finance, People mở /ceo hoặc /ceo?tab=… → chặn", () => {
  const def = V63_NAV["ceo-overview"];
  assert.equal(def.href, "/ceo");
  assert.equal(def.placeholder, undefined);
  assert.deepEqual([...def.anyOf], []);
  assert.equal(def.ceoRadarViewer, true);
  // Có mọi khoá (Admin / cấp tay ceo.view, ceo.overview) mà máy chủ không cho cờ ceoRadarViewer → không thấy mục.
  assert.equal(v63Menu("ceo", () => true).some((i) => i.key === "ceo-overview"), false);
  assert.equal(v63Menu("ceo", () => true, {}, { ceoRadarViewer: true }).some((i) => i.key === "ceo-overview"), true);
  assert.equal(activeV63NavKey("/ceo", "?tab=cash", []), "ceo-overview");
  assert.equal(v63RouteGate("/overview/ceo"), null, "luật trang tạm đã bỏ");
  for (const role of ["mgr", "staff", "fin", "ppl"] as const) {
    assert.equal(v63Menu(role, hasOf(role)).some((i) => i.key === "ceo-overview"), false, role);
    for (const path of ["/ceo", "/ceo?tab=goals", "/ceo?tab=ops", "/ceo?tab=clients", "/ceo?tab=xyz", "/ceo/list"]) {
      assert.equal(allows(path, ctxOf(role)), false, `${role} ${path}`);
    }
  }
  // Luật đường dẫn (chặn sớm khi chuyển trang) giữ như cũ: có 1 trong 2 quyền là qua — OGS-337: chính trang /ceo chặn tiếp nếu không
  // phải CEO V6.3 có khoá ceo.radar (ceo-access.test.ts); luật này còn để giữ quyền cũ của /ceo/process-templates.
  assert.equal(allows("/ceo", ctxOf("staff", { has: (p) => p === "ceo.overview" })), true);
  assert.equal(allows("/ceo", ctxOf("staff", { has: (p) => p === "ceo.view" })), true);
});

test("OGS-186 AC3: link cũ /commercial-ops — có clients.view thì qua (trang chuyển về Clients), không có thì Không có quyền", () => {
  for (const role of ["ceo", "mgr", "staff", "fin"] as const) assert.equal(allows("/commercial-ops", ctxOf(role)), true, role);
  assert.equal(allows("/commercial-ops", ctxOf("ppl")), false);
  // Người dùng cũ: cũng theo clients.view (luật "all").
  assert.equal(allows("/commercial-ops", ctxOf(null)), false);
  assert.equal(allows("/commercial-ops", ctxOf(null, { has: (p) => p === "clients.view" })), true);
  // commercial_ops.view (khoá còn trong danh mục) không còn mở được link này.
  assert.equal(allows("/commercial-ops", ctxOf(null, { has: (p) => p === "commercial_ops.view" })), false);
  assert.equal(V63_HREF.clients, "/crm");
});

// ---------- OGS-226: vai gộp Tài chính & Nhân sự ----------

test("OGS-226 AC1: vai gộp thấy đúng menu CEO bỏ Tổng quan CEO — cùng tên mục, cùng thứ tự; không có dòng Trang chủ nào", () => {
  const strip = (role: V63Role) => v63Menu(role, hasOf(role)).map((i) => i.key);
  const ceo = strip("ceo").filter((k) => k !== "ceo-overview");
  assert.deepEqual(strip("finppl"), ceo);
  const menu = v63Menu("finppl", hasOf("finppl"));
  for (const k of ["ceo-overview", "home", "finance-home", "people-home"] as const) assert.ok(!menu.some((i) => i.key === k), k);
  assert.ok(!menu.some((i) => i.overview));
  assert.equal(V63_OVERVIEW.finppl, null);
  // Kể cả khi có thêm mọi quyền (vd được cấp riêng): không hiện Tổng quan CEO.
  assert.ok(!v63Menu("finppl", () => true).some((i) => i.key === "ceo-overview"));
});

test("OGS-226: menu Finance riêng / People riêng giữ nguyên (có dòng Trang chủ của vai)", () => {
  assert.equal(v63Menu("fin", hasOf("fin"))[0].key, "finance-home");
  assert.equal(v63Menu("ppl", hasOf("ppl"))[0].key, "people-home");
});

// ---------- OGS-272: bỏ vai Sales & Operation, Quản lý kinh doanh có Vận hành thương mại ----------

test("OGS-272 AC2 / AC3: Quản lý kinh doanh có mục Vận hành thương mại (xem + sửa), vẫn có Trang chủ; /commerce mở được", () => {
  const menu = v63Menu("mgr", hasOf("mgr"));
  assert.deepEqual(
    menu.map((i) => i.key),
    ["home", "tasks", "attendance", "clients", "commerce", "company-hub", "chat", "notifications"],
  );
  assert.equal(menu.find((i) => i.overview)?.key, "home");
  assert.equal(menu.find((i) => i.key === "commerce")?.href, "/commerce");
  const ctx = ctxOf("mgr");
  assert.equal(allows("/commerce", ctx), true);
  // Mục tiêu / Sản phẩm vẫn chỉ CEO (OGS-267); Tài chính / Nhân sự không mở.
  for (const path of ["/goals", "/products", "/finance", "/overview/finance", "/hr/employees"]) assert.equal(allows(path, ctx), false, path);
});

test("OGS-272: mục Vận hành thương mại chỉ hiện khi có quyền (bị thu → ẩn, /commerce bị chặn); vai khác không có mục này", () => {
  const noCommerce = (p: PermissionKey) => hasOf("mgr")(p) && !p.startsWith("commerce.");
  assert.ok(!v63Menu("mgr", noCommerce).some((i) => i.key === "commerce"));
  assert.equal(allows("/commerce", ctxOf("mgr", { has: noCommerce })), false);
  for (const role of V63_ROLES.filter((r) => r !== "mgr")) {
    const keys = V63_ROLE_MENU[role].flat();
    for (const k of ["commerce", "goals", "products"] as const) assert.ok(!keys.includes(k), `${role} ${k}`);
  }
  assert.ok(!V63_ROLE_MENU.mgr.flat().includes("goals") && !V63_ROLE_MENU.mgr.flat().includes("products"));
});

test("OGS-272 AC5: người còn mã cũ salesops (chưa chạy SQL) đọc thành Quản lý kinh doanh — menu, thanh dưới, Trang chủ như mgr", () => {
  const role = parseV63Role("salesops");
  assert.equal(role, "mgr");
  assert.deepEqual(v63Menu(role!, hasOf("mgr")), v63Menu("mgr", hasOf("mgr")));
  assert.equal(V63_OVERVIEW[role!], "home");
  assert.ok(!(V63_ROLES as readonly string[]).includes("salesops"));
  assert.ok(!Object.keys(V63_ROLE_MENU).includes("salesops"));
});

test("OGS-381: space FIN → mục Báo cáo & Tài chính; space CRM trung tính không thuộc Khách hàng", () => {
  const spaces = [
    { id: "clients", name: "Clients", type: "CRM", key: "CRM" },
    { id: "fin", name: "Finance", type: "CRM", key: "FIN" },
    { id: "pep", name: "Nhân sự", type: "CRM", key: "PEP" },
  ];
  assert.equal(activeV63NavKey("/spaces/fin/work-items/w1", "", spaces), "finance");
  assert.equal(isClientsPath("/spaces/fin/work-items/w1", spaces), false);
  assert.equal(activeV63NavKey("/spaces/fin/settings", "", spaces), "data-hub");
  assert.equal(activeV63NavKey("/spaces/pep/work-items/w1", "", spaces), null);
  assert.equal(isClientsPath("/spaces/pep/board", spaces), false);
  assert.equal(activeV63NavKey("/spaces/clients/work-items/w1", "", spaces), "clients");
  assert.equal(isClientsPath("/spaces/clients/customers", spaces), true);
});

test("OGS-384 + OGS-443: General dưới Vận hành thương mại / cuối nhóm nghiệp vụ ở mọi vai, chỉ hiện khi có link space GEN; không có ở thanh dưới", () => {
  for (const role of V63_ROLES) {
    const has = (p: PermissionKey) => hasPermission(grantsOf(role), p);
    const keys = v63Menu(role, has, { general: "/spaces/gen" }).map((i) => i.key);
    assert.notEqual(keys[keys.indexOf("attendance") + 1], "general", role);
    assert.equal(keys[keys.indexOf("company-hub") - 1], "general", role);
    if (keys.includes("commerce")) assert.equal(keys[keys.indexOf("commerce") + 1], "general", role);
    assert.equal(v63Menu(role, has, { general: "/spaces/gen" }).find((i) => i.key === "general")?.href, "/spaces/gen", role);
    assert.ok(!v63Menu(role, has).some((i) => i.key === "general"), role);
    assert.ok(!(V63_ROLE_TABS[role] as readonly string[]).includes("general"), role);
  }
});

// ---------- OGS-443: CEO không thấy "Trang chủ"; General dưới Vận hành thương mại ----------

const GEN_LINK = { general: "/spaces/gen" };
const hasRoles = (roles: readonly V63Role[]) => (p: PermissionKey) => roles.some((r) => hasOf(r)(p));

test("OGS-443 AC1: tài khoản có vai CEO không có mục Trang chủ — kể cả khi giữ thêm vai khác (vd Quản lý kinh doanh)", () => {
  for (const other of V63_ROLES) {
    for (const roles of [["ceo", other], [other, "ceo"]] as V63Role[][]) {
      const menu = v63Menu(roles, hasRoles(roles), GEN_LINK, { ceoRadarViewer: true });
      assert.ok(!menu.some((i) => i.key === "home"), roles.join("+"));
    }
  }
  // CEO + Quản lý kinh doanh: vẫn có Vận hành thương mại, General ngay dưới; Tổng quan CEO là dòng tổng quan duy nhất.
  const keys = v63Menu(["ceo", "mgr"], hasRoles(["ceo", "mgr"]), GEN_LINK, { ceoRadarViewer: true }).map((i) => i.key);
  assert.equal(keys[0], "ceo-overview");
  assert.equal(keys[keys.indexOf("commerce") + 1], "general");
  assert.ok(!v63Menu("ceo", () => true, GEN_LINK, { ceoRadarViewer: true }).some((i) => i.key === "home"));
});

test("OGS-443 AC2: tài khoản không có vai CEO vẫn thấy Trang chủ như cũ (1 vai và nhiều vai)", () => {
  for (const roles of [["mgr"], ["staff"], ["mgr", "fin"], ["finppl", "mgr"], ["staff", "ppl"]] as V63Role[][]) {
    const menu = v63Menu(roles, hasRoles(roles), GEN_LINK);
    const home = menu.find((i) => i.key === "home");
    assert.ok(home, roles.join("+"));
    assert.equal(home.href, "/overview/home");
    assert.equal(home.overview, true);
  }
});

test("OGS-443 AC3 / AC4: có Vận hành thương mại → General ngay dưới; không có (kể cả bị thu quyền) → cuối nhóm nghiệp vụ, trước Company Hub", () => {
  const mgr = v63Menu("mgr", hasOf("mgr"), GEN_LINK).map((i) => i.key);
  assert.deepEqual(mgr, ["home", "tasks", "attendance", "clients", "commerce", "general", "company-hub", "chat", "notifications"]);
  // Nhiều vai, Vận hành thương mại nằm giữa nhóm: General vẫn ngay dưới, cùng nhóm.
  const menu = v63Menu(["mgr", "fin"], hasRoles(["mgr", "fin"]), GEN_LINK);
  const keys = menu.map((i) => i.key);
  assert.deepEqual(keys.slice(keys.indexOf("clients"), keys.indexOf("company-hub")), ["clients", "commerce", "general", "finance"]);
  assert.equal(menu[keys.indexOf("general")].group, menu[keys.indexOf("commerce")].group);
  // Bị thu quyền Vận hành thương mại → General về cuối nhóm nghiệp vụ.
  const noCommerce = (p: PermissionKey) => hasRoles(["mgr", "fin"])(p) && !p.startsWith("commerce.");
  const without = v63Menu(["mgr", "fin"], noCommerce, GEN_LINK).map((i) => i.key);
  assert.ok(!without.includes("commerce"));
  assert.equal(without[without.indexOf("company-hub") - 1], "general");
  // Vai không có Vận hành thương mại: General sau Khách hàng / Tài chính / Nhân sự.
  assert.deepEqual(
    v63Menu("ceo", hasOf("ceo"), GEN_LINK, { ceoRadarViewer: true }).map((i) => i.key),
    ["ceo-overview", "tasks", "attendance", "clients", "finance", "people", "general", "company-hub", "chat", "notifications"],
  );
});

test("OGS-443 AC5: /overview/home không thêm luật chặn mới — CEO gõ thẳng đường dẫn vẫn như trước", () => {
  assert.equal(v63RouteGate("/overview/home"), null);
});

test("OGS-384: trang của space General sáng mục General (Bảng, Danh sách, chi tiết việc); thanh dưới không sáng Dự án", () => {
  const spaces = [{ id: "gen", name: "General", type: "SIMPLE", key: "GEN" }];
  assert.equal(activeV63NavKey("/spaces/gen", "", spaces), "general");
  assert.equal(activeV63NavKey("/spaces/gen/board", "", spaces), "general");
  assert.equal(activeV63NavKey("/spaces/gen/work-items/w1", "", spaces), "general");
  assert.equal(activeV63NavKey("/spaces/gen/settings", "", spaces), "data-hub");
  // Space GEN chưa đổi sang loại Đơn giản → không phải General.
  assert.equal(activeV63NavKey("/spaces/gen", "", [{ ...spaces[0], type: "SCRUM" }]), null);
  const tabs = v63BottomTabs("ceo", () => true, { projects: "/projects", clients: "/crm" });
  assert.equal(activeV63Tab(tabs, "/spaces/gen/board", "", spaces, false, false), "home");
});
