import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import {
  canUseProducts,
  isProductPermissionKey,
  PRODUCT_PERMISSION_KEYS,
  PRODUCTS_CEO_ONLY_PREFIXES,
  type ProductPermissionKey,
  type ProductsUserCandidate,
} from "./products-ceo-model";
import { hasPermission, type UserGrants } from "@/lib/rbac/permission-model";
import { DEFAULT_ROLE_GRANTS, V63_ROLE_GRANTS } from "@/lib/rbac/catalog";
import { v63GateAllows, v63Menu, v63RouteGate, V63_ROLE_MENU, type V63GateContext } from "@/lib/app-shell/v63-nav-model";
import { parseV63Roles, V63_ROLES } from "@/lib/rbac/v63-model";
import { buildShellNav } from "@/lib/app-shell/shell-nav-model";
import { BUILTIN_MENU, PRODUCTS_VIEWER_PERM } from "@/lib/menu/menu-layout";

// OGS-267 bổ sung (Anna 25/12 15:39 "Ẩn luôn Products"): trang Products (/products — Danh sách Product line, quyền products.view / create /
// edit / delete) CHỈ CEO = vai V6.3 CEO hoặc vai CEO cũ, kèm đúng quyền products.*. Admin không có vai CEO, vai Kinh doanh & Vận hành,
// Tài chính & Nhân sự, vai cũ Sale / Operation, bot đều bị chặn. Cách làm như Goals (goal-ceo-model.test.ts).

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

const candidate = (a: Account, perm: ProductPermissionKey = "products.view"): ProductsUserCandidate => ({
  hasPermission: hasPermission(a.grants, perm),
  isSystem: a.grants.isSystem,
  hasAgentToken: a.hasAgentToken ?? false,
  v63Role: a.grants.v63Role,
  roleKeys: a.roleKeys,
});

const ALL_PRODUCTS = new Set<string>(PRODUCT_PERMISSION_KEYS);
// CEO V6.3: quyền mặc định v63_ceo không có products.* — Anna cấp trong bảng phân quyền (giả lập bằng quyền riêng).
const ALLOWED: Account[] = [
  acc("CEO V6.3 có quyền Products", ["v63_ceo"], { v63Role: "ceo", keys: new Set([...keysOf("v63_ceo"), ...ALL_PRODUCTS]) }),
  acc("vai CEO cũ (chưa chuyển V6.3)", ["ceo"]),
  acc("vai CEO cũ + vai V6.3 khác", ["ceo", "v63_mgr"], { v63Role: "mgr" }),
  acc("Admin có vai CEO V6.3", ["admin", "v63_ceo"], { isAdmin: true, v63Role: "ceo" }),
];
const DENIED: Account[] = [
  // Đúng tình huống của Trang: vai Kinh doanh & Vận hành, DB còn products.view (OGS-226 file SQL 1b), còn gộp vai cũ Sale / Operation.
  acc("Kinh doanh & Vận hành (DB còn Xem Products)", ["v63_salesops"], { v63Role: "salesops", keys: new Set([...keysOf("v63_salesops"), "products.view"]) }),
  acc("Kinh doanh & Vận hành + vai cũ Sale, Operation", ["v63_salesops", "sale", "operation"], { v63Role: "salesops" }),
  acc("Tài chính & Nhân sự + mọi quyền Products", ["v63_finppl"], { v63Role: "finppl", keys: new Set([...keysOf("v63_finppl"), ...ALL_PRODUCTS]) }),
  acc("Tài chính & Nhân sự + vai cũ Sale", ["v63_finppl", "sale"], { v63Role: "finppl" }),
  acc("vai cũ Sale", ["sale"]),
  acc("vai cũ Operation", ["operation"]),
  acc("Admin hệ thống (không có vai CEO)", ["admin"], { isAdmin: true }),
  acc("Admin + vai V6.3 Quản lý", ["admin", "v63_mgr"], { isAdmin: true, v63Role: "mgr" }),
  acc("bot (tài khoản SYSTEM) gán vai CEO", ["ceo"], { isSystem: true, v63Role: "ceo" }),
  acc("bot có token agent gán vai CEO", ["ceo"], { v63Role: "ceo" }, { hasAgentToken: true }),
  acc("CEO V6.3 chưa có quyền Products", ["v63_ceo"], { v63Role: "ceo" }),
];

test("chỗ kiểm chung: CEO (vai V6.3 hoặc vai cũ) có quyền products.* mới được dùng Products", () => {
  for (const a of ALLOWED) assert.equal(canUseProducts(candidate(a)), true, a.name);
  for (const a of DENIED) assert.equal(canUseProducts(candidate(a)), false, a.name);
  // Tạo / sửa / xoá: người không phải CEO có đủ quyền vẫn bị chặn; CEO cũ (chỉ có products.view) không sửa được.
  for (const perm of ["products.create", "products.edit", "products.delete"] as const) {
    assert.equal(canUseProducts(candidate(DENIED[2], perm)), false, `Tài chính & Nhân sự ${perm}`);
    assert.equal(canUseProducts(candidate(ALLOWED[0], perm)), true, `CEO V6.3 ${perm}`);
    assert.equal(canUseProducts(candidate(ALLOWED[1], perm)), false, `CEO cũ chưa có ${perm}`);
  }
});

const ctxOf = (a: Account): V63GateContext => ({
  isV63: a.grants.v63Role != null,
  has: (p) => hasPermission(a.grants, p),
  productsViewer: canUseProducts(candidate(a)),
});
const PATHS = ["/products", "/products?x=1", "/products/p1/edit"];

test("/products và trang sửa — chặn theo đường dẫn với MỌI người không phải CEO, CEO mở được", () => {
  for (const path of PATHS) assert.deepEqual(v63RouteGate(path), { kind: "products" }, path);
  for (const a of ALLOWED) for (const path of PATHS) assert.equal(v63GateAllows(v63RouteGate(path)!, ctxOf(a)), true, `${a.name} ${path}`);
  for (const a of DENIED) for (const path of PATHS) assert.equal(v63GateAllows(v63RouteGate(path)!, ctxOf(a)), false, `${a.name} ${path}`);
  assert.equal(v63GateAllows({ kind: "products" }, { isV63: true, has: () => true }), false, "không truyền productsViewer = chặn");
  assert.deepEqual([...PRODUCTS_CEO_ONLY_PREFIXES], ["/products"]);
  for (const path of ["/productsx", "/product-week", "/bugs", "/spaces/s1/roadmap"]) {
    assert.notDeepEqual(v63RouteGate(path), { kind: "products" }, path);
  }
});

test("menu V6.3 — mục Sản phẩm chỉ hiện với người được xem Products, ở mọi vai", () => {
  for (const role of V63_ROLES) {
    const all = () => true;
    assert.equal(v63Menu(role, all).some((i) => i.key === "products"), false, `${role} không có ngữ cảnh`);
    assert.equal(v63Menu(role, all, {}, { productsViewer: false }).some((i) => i.key === "products"), false, `${role} không phải CEO`);
  }
  const salesops = DENIED[0];
  // OGS-272: mã cũ salesops đọc thành Quản lý kinh doanh (parseV63Role) — vẫn không có Sản phẩm.
  const nav = buildShellNav({
    v63Roles: parseV63Roles("salesops"),
    has: (p) => hasPermission(salesops.grants, p),
    productsViewer: canUseProducts(candidate(salesops)),
    legacyAccess: { ceoView: false, financeView: false, commerceView: true, companyHubView: true, projectsView: false, dataHubView: false, hrView: false },
    spaces: [],
    label: (k) => k,
  });
  assert.deepEqual(nav.navItems.map((i) => i.key).filter((k) => k === "products"), [], "Kinh doanh & Vận hành không còn mục Sản phẩm");
  // OGS-272: bỏ menu Kinh doanh & Vận hành (nơi duy nhất có vị trí mục Sản phẩm) — không menu V6.3 nào còn mục này.
  for (const role of V63_ROLES) assert.ok(!V63_ROLE_MENU[role].flat().includes("products"), role);
});

test("menu cũ — mục Product line theo cổng riêng PRODUCTS_VIEWER_PERM (không theo products.view)", () => {
  assert.equal(BUILTIN_MENU.find((b) => b.key === "products")?.perm, PRODUCTS_VIEWER_PERM);
  assert.match(read("src/app/(dashboard)/layout.tsx"), /perm === PRODUCTS_VIEWER_PERM\s*\?\s*shellNav\.productsViewer/);
  const server = read("src/lib/app-shell/shell-nav-server.ts");
  assert.match(server, /canViewProductsUser\(userId\)/);
  // Danh sách quyền gửi xuống giao diện / GET /me bỏ products.* khi không được xem Products.
  assert.match(server, /\.filter\(\(k\) => productsViewer \|\| !isProductPermissionKey\(k\)\)/);
  assert.equal(isProductPermissionKey("products.view"), true);
  assert.equal(isProductPermissionKey("products.delete"), true);
  assert.equal(isProductPermissionKey("goals.view"), false);
});

test("quyền mặc định: không vai V6.3 nào ngoài CEO có quyền Products (bỏ products.view khỏi Kinh doanh & Vận hành)", () => {
  for (const role of ["v63_finppl", "v63_fin", "v63_ppl", "v63_mgr", "v63_staff"] as const) {
    assert.equal(DEFAULT_ROLE_GRANTS[role].some(isProductPermissionKey), false, role);
    assert.equal(V63_ROLE_GRANTS[role].some(isProductPermissionKey), false, role);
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

/** Bỏ chú thích — chỉ rà code chạy. */
function codeOnly(src: string): string {
  return src
    .replace(/\/\*[^]*?\*\//g, "")
    .split("\n")
    .map((line) => line.replace(/(^|\s)\/\/.*$/, ""))
    .join("\n");
}

test("rà: không còn chỗ nào kiểm products.* trực tiếp (chỉ chỗ kiểm chung + catalog quyền)", () => {
  const allowed = new Set(["src/lib/products-access.ts", "src/lib/products-ceo-model.ts", "src/lib/rbac/catalog.ts"]);
  const hits: string[] = [];
  for (const file of walk(join(root, "src"))) {
    const rel = relative(root, file).split("\\").join("/");
    if (allowed.has(rel)) continue;
    const code = codeOnly(readFileSync(file, "utf8"));
    // Chuỗi quyền dùng trong lời gọi kiểm (can / requirePermission / hasPermission / anyOf…). Lời gọi qua chỗ kiểm chung thì được.
    for (const m of code.matchAll(/(\w+)\(([^()]*?)["'`]products\.(view|create|edit|delete)["'`]/g)) {
      if (m[1] === "canUseProductsUser" || m[1] === "requireProductsPermission") continue;
      hits.push(`${rel} ${m[1]}`);
    }
    if (/anyOf:\s*\[[^\]]*["'`]products\./.test(code)) hits.push(`${rel} anyOf`);
  }
  assert.deepEqual(hits, [], `còn kiểm products.* trực tiếp: ${hits.join(", ")}`);
});

test("nối dây: action Product line, trang /products → chỗ kiểm chung, màn Không có quyền", () => {
  const actions = read("src/actions/products.ts");
  assert.doesNotMatch(actions, /requirePermission\(/);
  const bodies = [...actions.matchAll(/export async function (\w+)\([^]*?\n\}(?=\n|$)/g)];
  assert.deepEqual(bodies.map((b) => b[1]).sort(), ["createProduct", "deleteProduct", "getAllProducts", "updateProduct"]);
  for (const [body, name] of bodies) assert.match(body, /^export async function \w+\([^)]*\)[^{]*\{\n  await requireProductsPermission\("products\.\w+"\);/, name);
  for (const rel of ["src/app/(dashboard)/products/page.tsx", "src/app/(dashboard)/products/[id]/edit/page.tsx"]) {
    const src = read(rel);
    assert.match(src, /if \(!\(await canViewProductsUser\(session\.user\.id\)\)\) forbidden\(\);/, rel);
    assert.doesNotMatch(src, /redirect\("\/calendar"\)/, rel);
  }
  assert.match(read("src/app/(dashboard)/products/layout.tsx"), /await enforceAreaGate\(\);/);
  const access = read("src/lib/products-access.ts");
  assert.match(access, /export async function requireProductsPermission\(perm: ProductPermissionKey\) \{\n  const session = await requireAuth\(\);\n  if \(!\(await canUseProductsUser\(session\.user\.id, perm\)\)\) throw new ActionError\(PRODUCTS_DENIED\);/);
  const forbiddenSrc = read("src/lib/rbac/forbidden.ts");
  const at = forbiddenSrc.indexOf('if (gate.kind === "products") return v63GateAllows(gate, { isV63: false, has: () => false, productsViewer: await canViewProductsUser(userId) });');
  assert.ok(at > 0);
  assert.ok(at < forbiddenSrc.indexOf("if (!isV63 && !("), "kiểm Products trước khi cho người dùng cũ qua");
});
