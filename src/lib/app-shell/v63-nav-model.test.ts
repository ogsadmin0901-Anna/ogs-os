import { test } from "node:test";
import assert from "node:assert/strict";
import { V63_ROLE_GRANTS, type PermissionKey } from "@/lib/rbac/catalog";
import { hasPermission, type UserGrants } from "@/lib/rbac/permission-model";
import { V63_BASE_ROLES, V63_ROLES, v63RoleKey, type V63BaseRole, type V63Role } from "@/lib/rbac/v63-model";
import { MY_WORK_HREF } from "@/lib/app-shell/app-nav-model";
import {
  activeV63NavKey,
  activeV63Tab,
  v63BottomTabs,
  v63GateAllows,
  v63Menu,
  v63RouteGate,
  V63_HREF,
  V63_NAV,
  V63_OVERVIEW,
  V63_ROLE_MENU,
  type V63GateContext,
  type V63NavKey,
} from "./v63-nav-model";

// OGS-166 AC1 / AC2 / AC3 / AC7: menu trái, thanh dưới, tab Home theo vai trò và chặn link ngoài quyền.

const grantsOf = (role: V63Role, extra: PermissionKey[] = []): UserGrants => ({
  isAdmin: false,
  isSystem: false,
  keys: new Set([...V63_ROLE_GRANTS[v63RoleKey(role)], ...extra]),
  v63Role: role,
});
const hasOf = (role: V63Role) => (perm: PermissionKey) => hasPermission(grantsOf(role), perm);

/** Bảng mục 7 của spec (dấu · = nhóm). */
const SPEC_MENU: Record<V63Role, V63NavKey[][]> = {
  ceo: [
    ["ceo-overview"],
    ["tasks", "calendar", "attendance"],
    // OGS-186: bỏ Commercial Operations.
    // OGS-214: "Hệ thống" chuyển vào menu Account (Cài đặt công ty).
    ["clients", "finance", "people"],
    // OGS-183: bỏ Bản đồ module khỏi menu CEO (thành tab "Quyền theo vai trò" của trang Hệ thống). OGS-214: bỏ "Gửi góp ý" (vào Account).
    ["company-hub", "chat", "notifications"],
  ],
  mgr: [["home"], ["tasks", "calendar", "attendance"], ["clients"], ["company-hub", "chat", "notifications"]],
  staff: [["home"], ["tasks", "calendar", "attendance"], ["clients"], ["company-hub", "chat", "notifications"]],
  fin: [["finance-home"], ["tasks", "calendar", "attendance"], ["finance", "clients"], ["company-hub", "chat", "notifications"]],
  ppl: [["people-home"], ["tasks", "calendar", "attendance"], ["people"], ["company-hub", "chat", "notifications"]],
  // OGS-226: vai gộp Tài chính & Nhân sự = menu CEO bỏ Tổng quan CEO (không dòng Trang chủ).
  finppl: [["tasks", "calendar", "attendance"], ["clients", "finance", "people"], ["company-hub", "chat", "notifications"]],
  // OGS-226 v2: Sales & Operation = menu CEO bỏ Tổng quan CEO, Tài chính, Nhân sự; thêm Vận hành thương mại, Sản phẩm. OGS-267: Mục tiêu
  // và Sản phẩm chỉ CEO — vai này không thấy.
  salesops: [["tasks", "calendar", "attendance"], ["clients", "commerce"], ["company-hub", "chat", "notifications"]],
};

test("AC1: menu trái của từng vai trò đúng bảng mục 7 (thứ tự + nhóm) với quyền mặc định của vai trò", () => {
  for (const role of V63_ROLES) {
    const menu = v63Menu(role, hasOf(role));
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
    const menu = v63Menu(role, hasOf(role));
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
  for (const role of ["mgr", "staff", "fin", "finppl", "salesops"] as const) assert.deepEqual(keys(role), ["home", "tasks", "calendar", "clients", "notifications"], role);
  assert.deepEqual(keys("ppl"), ["home", "tasks", "people", "calendar", "notifications"]);
  const ceo = v63BottomTabs("ceo", hasOf("ceo"), links);
  assert.equal(ceo[0].href, null);
  assert.equal(ceo[1].href, MY_WORK_HREF);
  assert.equal(ceo[3].href, "/spaces/s1/customers");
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

test("mục đang mở: Việc / Lịch cùng /calendar, Clients theo space CRM, People = khu /hr, trang tổng quan", () => {
  const spaces = [
    { id: "crm1", name: "Clients", type: "CRM" },
    { id: "dev1", name: "Dev", type: "SCRUM" },
  ];
  assert.equal(activeV63NavKey("/calendar", "view=tasks", spaces), "tasks");
  assert.equal(activeV63NavKey("/calendar", "", spaces), "calendar");
  assert.equal(activeV63NavKey("/spaces/crm1/pipeline", "", spaces), "clients");
  assert.equal(activeV63NavKey("/spaces/dev1/backlog", "", spaces), null);
  assert.equal(activeV63NavKey("/spaces/zz/customers/abc", "", []), "clients");
  assert.equal(activeV63NavKey("/hr/employees", "", spaces), "people");
  assert.equal(activeV63NavKey("/overview/finance", "", spaces), "finance-home");
  assert.equal(activeV63NavKey("/finance", "tab=invoices", spaces), "finance");
  // OGS-226 v2: Mục tiêu / Sản phẩm / Vận hành thương mại có mục riêng (menu Sales & Operation); trang ngoài menu (Hồ sơ) → null.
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

test("OGS-188 AC1 / AC6: CEO Overview mở /ceo (menu trái + menu chính của thanh dưới), không còn trang tạm; Manager, Staff, Finance, People mở /ceo hoặc /ceo?tab=… → chặn", () => {
  const def = V63_NAV["ceo-overview"];
  assert.equal(def.href, "/ceo");
  assert.equal(def.placeholder, undefined);
  assert.deepEqual([...def.anyOf], ["ceo.overview", "ceo.view"]);
  assert.equal(activeV63NavKey("/ceo", "?tab=ops", []), "ceo-overview");
  assert.equal(v63RouteGate("/overview/ceo"), null, "luật trang tạm đã bỏ");
  for (const role of ["mgr", "staff", "fin", "ppl"] as const) {
    assert.equal(v63Menu(role, hasOf(role)).some((i) => i.key === "ceo-overview"), false, role);
    for (const path of ["/ceo", "/ceo?tab=goals", "/ceo?tab=ops", "/ceo?tab=clients", "/ceo?tab=xyz", "/ceo/list"]) {
      assert.equal(allows(path, ctxOf(role)), false, `${role} ${path}`);
    }
  }
  // Có 1 trong 2 quyền là qua (V6.3 CEO có cả hai).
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

// ---------- OGS-226 v2: vai Sales & Operation ----------

test("OGS-226 AC6: Sales & Operation — menu đúng mục 7, mở được Vận hành thương mại; /finance, /goals và /products (OGS-267) bị chặn", () => {
  const menu = v63Menu("salesops", hasOf("salesops"));
  assert.deepEqual(
    menu.map((i) => i.key),
    ["tasks", "calendar", "attendance", "clients", "commerce", "company-hub", "chat", "notifications"],
  );
  assert.ok(!menu.some((i) => i.overview), "không có dòng Trang chủ");
  for (const k of ["ceo-overview", "finance", "people", "home", "finance-home", "people-home"] as const) assert.ok(!menu.some((i) => i.key === k), k);
  assert.equal(menu.find((i) => i.key === "commerce")?.href, "/commerce");
  // OGS-267: người được xem Goals / Products (CEO) mới có mục Mục tiêu / Sản phẩm.
  assert.equal(v63Menu("salesops", hasOf("salesops"), {}, { productsViewer: true }).find((i) => i.key === "products")?.href, "/products");
  assert.equal(v63Menu("salesops", hasOf("salesops"), {}, { goalsViewer: true }).find((i) => i.key === "goals")?.href, "/goals");
  assert.equal(V63_OVERVIEW.salesops, null);
  const ctx = ctxOf("salesops");
  for (const path of ["/commerce", "/crm"]) {
    const gate = v63RouteGate(path);
    assert.ok(gate === null || v63GateAllows(gate, ctx), path);
  }
  assert.equal(v63GateAllows(v63RouteGate("/goals")!, ctx), false);
  assert.equal(v63GateAllows(v63RouteGate("/products")!, ctx), false);
  assert.equal(v63GateAllows(v63RouteGate("/finance")!, ctx), false);
  assert.equal(v63GateAllows(v63RouteGate("/overview/finance")!, ctx), false);
  assert.equal(v63GateAllows(v63RouteGate("/hr/employees")!, ctx), false);
});

test("OGS-226: 3 mục mới chỉ hiện khi có quyền (quyền bị thu → ẩn), vai khác không có 3 mục này", () => {
  const noCommerce = v63Menu("salesops", (p) => hasOf("salesops")(p) && !p.startsWith("commerce."));
  assert.ok(!noCommerce.some((i) => i.key === "commerce"));
  // OGS-267: Mục tiêu / Sản phẩm theo "được xem Goals / Products" (chỉ CEO), không theo khoá quyền.
  assert.ok(!noCommerce.some((i) => i.key === "goals"));
  assert.ok(!noCommerce.some((i) => i.key === "products"));
  assert.ok(v63Menu("salesops", (p) => hasOf("salesops")(p) && !p.startsWith("commerce."), {}, { productsViewer: true }).some((i) => i.key === "products"));
  for (const role of V63_ROLES.filter((r) => r !== "salesops")) {
    const keys = V63_ROLE_MENU[role].flat();
    for (const k of ["commerce", "goals", "products"] as const) assert.ok(!keys.includes(k), `${role} ${k}`);
  }
});
