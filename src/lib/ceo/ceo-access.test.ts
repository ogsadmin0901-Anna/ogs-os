// node:test — chạy: npx tsx --test src/lib/ceo/ceo-access.test.ts
// Quyền CEO Command Center (OGS-36 → OGS-188 → OGS-337, Anna chốt 28/12): cả 7 tab của /ceo CHỈ CEO V6.3 có khoá ceo.radar (luật CEO Radar)
// — trang trả 403 TRƯỚC khi đọc dữ liệu, API / action riêng của trang chặn, mục menu "Tổng quan CEO" ẩn với người khác (kể cả Admin).
// API dùng chung với trang khác (báo cáo OT) và /ceo/process-templates giữ quyền cũ. Số tiền vẫn cần thêm finance.view (OGS-190).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PERMISSIONS, PERMISSION_MODULES, DEFAULT_ROLE_GRANTS, EXPLICIT_ONLY_PERMISSIONS } from "@/lib/rbac/catalog";
import { BUILTIN_MENU, CEO_RADAR_VIEWER_PERM, defaultLayout, resolveMenu } from "@/lib/menu/menu-layout";
import { CEO_LEGACY_PERMISSIONS, CEO_PERMISSION, CEO_PATH } from "@/lib/ceo/ceo-overview-model";
import { V63_NAV, v63Menu } from "@/lib/app-shell/v63-nav-model";
import { visibleAppNav, type AppNavAccess } from "@/lib/app-shell/app-nav-model";

const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), "utf8");
const noComments = (src: string) => src.replace(/\/\/[^\n]*/g, "");

test("quyền 'Xem Tổng quan CEO' vẫn có trong catalog (dùng chung Goals / Dự án), mặc định chỉ vai trò CEO; khoá ceo.radar là quyền chỉ gán", () => {
  const perm = PERMISSIONS.find((p) => p.key === CEO_PERMISSION);
  assert.ok(perm);
  assert.ok(PERMISSION_MODULES.some((m) => m.key === perm.module));
  const holders = Object.entries(DEFAULT_ROLE_GRANTS)
    .filter(([, grants]) => (grants as readonly string[]).includes(CEO_PERMISSION))
    .map(([role]) => role);
  assert.deepEqual(holders, ["ceo", "v63_ceo"]);
  // Khoá của CEO Command Center: chỉ vai V6.3 CEO có sẵn; Admin không tự có (quyền chỉ gán).
  assert.ok(EXPLICIT_ONLY_PERMISSIONS.has("ceo.radar"));
  const radarHolders = Object.entries(DEFAULT_ROLE_GRANTS)
    .filter(([, grants]) => (grants as readonly string[]).includes("ceo.radar"))
    .map(([role]) => role);
  assert.deepEqual(radarHolders, ["v63_ceo"]);
});

test("OGS-337 AC3: menu cũ — mục Tổng quan CEO theo cổng riêng CEO_RADAR_VIEWER_PERM (không theo ceo.view); layout tính bằng luật CEO Radar", () => {
  const item = BUILTIN_MENU.find((b) => b.key === "ceo");
  assert.equal(item?.href, CEO_PATH);
  assert.equal(item?.perm, CEO_RADAR_VIEWER_PERM);
  const hrefs = (canSee: (p: string) => boolean) => resolveMenu(defaultLayout(), canSee).flatMap((s) => s.items.map((i) => i.href));
  assert.ok(hrefs((p) => p === CEO_RADAR_VIEWER_PERM).includes(CEO_PATH));
  // Có ceo.view / ceo.overview mà không phải CEO V6.3 → không thấy.
  assert.equal(hrefs((p) => p === CEO_PERMISSION || p === "ceo.overview").includes(CEO_PATH), false);
  const layout = read("src/app/(dashboard)/layout.tsx");
  assert.match(layout, /perm === CEO_RADAR_VIEWER_PERM\s*\?\s*shellNav\.ceoRadarViewer/);
  const shell = read("src/lib/app-shell/shell-nav-server.ts");
  assert.match(shell, /canUseCeoRadarUser\(userId\)/);
  assert.match(shell, /ceoView: ceoRadarViewer,/);
});

test("OGS-337 AC3: menu V6.3 — mục Tổng quan CEO chỉ hiện khi là CEO V6.3 có khoá ceo.radar (Admin / quyền cấp tay không thấy)", () => {
  assert.equal(V63_NAV["ceo-overview"].ceoRadarViewer, true);
  assert.deepEqual(V63_NAV["ceo-overview"].anyOf, []);
  const all = () => true;
  const keys = (ctx: { ceoRadarViewer?: boolean }) => v63Menu("ceo", all, {}, ctx).map((i) => i.key);
  assert.ok(keys({ ceoRadarViewer: true }).includes("ceo-overview"));
  assert.equal(keys({}).includes("ceo-overview"), false);
  // Menu cũ (người không có vai V6.3): mục 03 theo cờ ceoView = luật CEO Radar.
  const access: AppNavAccess = { ceoView: false, financeView: true, commerceView: true, companyHubView: true, projectsView: true, dataHubView: false, hrView: true };
  assert.equal(visibleAppNav(access).some((i) => i.key === "ceo"), false);
  assert.ok(visibleAppNav({ ...access, ceoView: true }).some((i) => i.key === "ceo"));
});

test("OGS-337 AC3: /ceo (mọi tab) — dòng đầu chặn 403 khi không phải CEO V6.3 có khoá ceo.radar, trước khi đọc tab / nạp dữ liệu", () => {
  const src = read("src/app/(dashboard)/ceo/page.tsx");
  const body = src.slice(src.indexOf("export default async function"));
  const lines = body.split("\n").map((l) => l.trim());
  assert.equal(lines[1], "const session = await requireAuth();");
  assert.equal(lines[2], "if (!(await canUseCeoRadar(session))) forbidden();");
  assert.doesNotMatch(noComments(src), /requirePermissionOrForbidden|CEO_PAGE_PERMISSIONS|ceo\.overview|"ceo\.view"/);
  // Luật dùng chung = luật CEO Radar (CEO V6.3 + khoá ceo.radar; bot không qua).
  const access = read("src/lib/ceo/ceo-access-server.ts");
  assert.match(access, /radarAccessAllowed\(\{ systemCeo, hasRadarKey \}\)/);
  assert.match(access, /session\.user\.role === "SYSTEM"/);
});

test("OGS-337 AC3: API / action riêng của trang /ceo cùng luật CEO Radar (tab AI, tab Hiệu suất, Radar, nút Quay lại)", () => {
  const alerts = read("src/lib/ceo/ceo-alerts-server.ts");
  assert.match(alerts, /export async function canUseCeoAlerts\(session: AuthSession\): Promise<boolean> \{\n  return canUseCeoRadar\(session\);\n\}/);
  for (const route of ["src/app/api/v1/ceo-alerts/route.ts", "src/app/api/v1/ceo-alerts/thresholds/route.ts", "src/app/api/v1/ceo-alerts/seen/route.ts"]) {
    assert.match(read(route), /if \(!\(await canUseCeoAlerts\(session\)\)\) throw new ApiV1Error\(403/, route);
  }
  assert.match(read("src/actions/ceo-alerts.ts"), /requireCeoAlertsUser\(\)/);
  const tasks = read("src/lib/ceo/ceo-tasks-server.ts");
  assert.match(tasks, /if \(!\(await canUseCeoRadar\(session\)\)\) throw new ActionError\(CEO_DENIED\);/);
  assert.match(read("src/actions/ceo-tasks.ts"), /await requireCeoTasksViewer\(\)/);
  // Không chỗ nào của trang / API riêng còn mở bằng quyền cũ.
  for (const file of ["src/lib/ceo/ceo-alerts-server.ts", "src/lib/ceo/ceo-tasks-server.ts", "src/app/(dashboard)/ceo/page.tsx"]) {
    assert.doesNotMatch(noComments(read(file)), /hasAnyPermission|CEO_LEGACY_PERMISSIONS/, file);
  }
  // Nút Quay lại: /ceo, /ceo/list theo luật CEO Radar; trang con khác giữ quyền cũ.
  const back = read("src/actions/back-nav.ts");
  assert.match(back, /if \(!\(await canUseCeoRadarUser\(userId\)\)\) continue;/);
  assert.deepEqual([...CEO_LEGACY_PERMISSIONS], ["ceo.overview", "ceo.view"]);
});

test("OGS-337: /ceo/process-templates giữ quyền cũ; API báo cáo OT dùng chung giữ quyền cũ (vai People vẫn xem ở Chấm công & OT — AC6)", () => {
  const tpl = read("src/app/(dashboard)/ceo/process-templates/page.tsx");
  assert.match(tpl, /if \(!canViewOpsTemplate\(await opsActorOf\(session\)\)\) forbidden\(\);/);
  assert.doesNotMatch(tpl, /canUseCeoRadar/);
  for (const route of ["src/app/api/v1/attendance/ot/report/route.ts", "src/app/api/v1/attendance/ot/report/export/route.ts"]) {
    assert.doesNotMatch(read(route), /canUseCeoRadar|ceo-access-server/, route);
  }
});

test("OGS-190 AC6: số tiền của tab Dòng tiền & Công nợ / Danh mục khách hàng chỉ đọc khi có finance.view", () => {
  const src = read("src/app/(dashboard)/ceo/page.tsx");
  assert.match(src, /const finance = await financeViewerOf\(session\.user\.id\);/);
  // OGS-340: phần số của tab Dòng tiền (5 thẻ + 6 KPI + biểu đồ + Top 5) chỉ vẽ — và chỉ đọc DB — khi có finance.view.
  assert.match(src, /finance\.canView \?[\s\S]*<CeoCashTab /);
  // OGS-341: tab Danh mục khách hàng nạp trong Suspense, số tiền theo finance.view (ceo-clients-server.ts chỉ đọc tiền khi canViewMoney).
  assert.match(src, /<CeoClientsTab session=\{session\} period=\{period\} today=\{today\} canViewMoney=\{finance\.canView\}/);
  // Kiểm quyền khung (403) đứng trước mọi lần nạp dữ liệu.
  const gate = src.indexOf("if (!(await canUseCeoRadar(session))) forbidden();");
  for (const load of ["<CeoCashTab ", "<CeoClientsTab ", "financeViewerOf(", "<CeoPeopleTab "]) {
    assert.ok(src.indexOf(load) > gate && gate > 0, `${load} phải sau cổng quyền`);
  }
});

test("OGS-380: 7 tab cùng 1 phần đầu (CeoTabHero, ngay dưới thanh tab, ngoài Suspense); hộp Chờ CEO duyệt bỏ ở mọi tab", () => {
  const page = read("src/app/(dashboard)/ceo/page.tsx");
  const ai = read("src/components/ceo/ceo-ai-tab.tsx");
  const tasks = read("src/components/ceo/ceo-tasks-tab.tsx");
  // Mọi nhánh tab đều vẽ thanh tab chung (CeoHeader có shell) — tab AI / Hiệu suất truyền shell vào component riêng.
  const headers = page.match(/<CeoHeader [^>]*shell=\{shell\} \/>/g) ?? [];
  assert.equal(headers.length, 6);
  assert.match(page, /<CeoAiTab session=\{session\} locale=\{locale\} shell=\{shell\} \/>/);
  assert.match(page, /<CeoTasksTab [^>]*shell=\{shell\} \/>/);
  // Phần đầu chung: 5 tab trong page.tsx (qua hero(...)) + Hiệu suất + AI trong component riêng — ngay sau thanh tab, trước Suspense.
  for (const tab of ["goals", "radar", "people", "clients", "cash"]) {
    const at = page.indexOf(`hero("${tab}"`);
    assert.ok(at > 0, tab);
    const header = page.lastIndexOf("<CeoHeader ", at);
    assert.ok(header > 0 && !page.slice(header, at).includes("<Suspense"), `${tab}: phần đầu ngay sau thanh tab`);
  }
  assert.match(page, /<CeoTabHero tab=\{key\} locale=\{locale\} title=\{title\} desc=\{desc\} period=\{shell\.period\} today=\{today\} \/>/);
  assert.match(tasks, /<CeoHeader [^>]*shell=\{shell\} \/>\s*<CeoTabHero tab="tasks" /);
  assert.match(ai, /<CeoHeader [^>]*shell=\{shell\} \/>\s*<CeoTabHero tab="ai" /);
  // Khung chung: thanh tab không còn chỗ đặt bộ chọn kỳ / hộp duyệt.
  const ui = read("src/components/ceo/ceo-ui.tsx");
  assert.doesNotMatch(ui, /CeoApprovalsBox|CeoPeriodBar|toolbar/);
  // Phần đầu chung = khung tab Dòng tiền: dòng nhỏ «TỔNG QUAN CEO · <tên tab>», tiêu đề, dòng phụ | Kỳ báo cáo + Làm mới; tự xuống dòng.
  const hero = read("src/components/ceo/ceo-tab-hero.tsx");
  assert.match(hero, /flex flex-wrap items-end justify-between gap-4/);
  assert.match(hero, /t\("eyebrow", \{ tab: bizMessages\(locale\)\.tabs\[tab\] \}\)/);
  assert.match(hero, /<CeoPeriodBar value=\{period\} today=\{today\} linked label=\{t\("kyBaoCao"\)\} \/>\s*<CeoRefreshButton \/>/);
  // Hộp Chờ CEO duyệt bỏ hẳn (Anna 29/12): không còn component, không nạp ở trang, không còn ở tab nào.
  assert.equal(existsSync(join(process.cwd(), "src/components/ceo/ceo-approvals-box.tsx")), false);
  for (const file of [
    "src/app/(dashboard)/ceo/page.tsx",
    "src/components/ceo/ceo-ui.tsx",
    "src/components/ceo/ceo-ai-tab.tsx",
    "src/components/ceo/ceo-cash-tab.tsx",
    "src/components/ceo/ceo-tasks-tab.tsx",
    "src/components/ceo/ceo-clients-view.tsx",
    "src/components/ceo/people/ceo-people-tab.tsx",
    "src/components/ceo/radar/radar-view.tsx",
  ]) {
    assert.doesNotMatch(read(file), /CeoApprovalsBox|ceo-approvals-box|approvalsOpen/, file);
  }
  assert.doesNotMatch(page, /loadCeoApprovals/);
  // Khối cũ trong tab Dòng tiền đã bỏ từ trước (không hiện 2 lần).
  assert.doesNotMatch(read("src/components/ceo/ceo-ops-view.tsx"), /function Approvals|data\.approvals|approvals:/);
});
