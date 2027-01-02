import { test } from "node:test";
import assert from "node:assert/strict";
import { spaceEntryHref, visibleAppNav, type AppNavAccess } from "@/lib/app-shell/app-nav-model";
import { mobileTabs } from "@/lib/app-shell/shell-ux-model";
import { V63_MGR_EXTRA_GRANTS, V63_ROLE_GRANTS, type PermissionKey } from "@/lib/rbac/catalog";
import { buildShellNav, shellBottomTabs, type ShellNavInput } from "./shell-nav-model";

// OGS-166: 1 model menu cho layout web + GET /me. AC7: người chưa có v63_role → đúng menu cũ (như trước việc này).

const spaces = [
  { id: "crm1", name: "Clients", type: "CRM" },
  { id: "dev1", name: "Dev", type: "SCRUM" },
];
const access: AppNavAccess = {
  ceoView: false,
  financeView: true,
  commerceView: false,
  companyHubView: true,
  allWorkView: false,
  projectsView: true,
  dataHubView: false,
  hrView: false,
};
const label = (key: string, v63: boolean) => `${v63 ? "v63" : "old"}:${key}`;
const input = (over: Partial<ShellNavInput>): ShellNavInput => ({ v63Roles: [], has: () => false, legacyAccess: access, spaces, label, ...over });

test("AC7: không có v63_role → menu cũ y như trước (visibleAppNav + link space đầu tiên), thanh dưới cũ", () => {
  const nav = buildShellNav(input({}));
  assert.equal(nav.v63Role, null);
  assert.equal(nav.v63Tabs, null);
  const before = visibleAppNav(access).map((i) => ({
    key: i.key,
    num: i.num,
    label: `old:${i.key}`,
    href: i.key === "crm" || i.key === "projects" ? spaceEntryHref(i.key, spaces) : i.href,
  }));
  assert.deepEqual(nav.navItems, before);
  const legacyTabs = mobileTabs(before, null, "", false).map((t) => ({ key: t.key, href: t.href }));
  assert.deepEqual(shellBottomTabs(nav), legacyTabs);
});

test("có v63_role → menu V6.3 (nhãn V6.3, nhóm, dòng tổng quan), Clients mở space CRM đầu tiên, thanh dưới 5 mục của vai trò", () => {
  const keys = new Set<PermissionKey>(V63_ROLE_GRANTS.v63_mgr);
  const nav = buildShellNav(input({ v63Roles: ["mgr"], has: (p) => keys.has(p) }));
  assert.equal(nav.v63Role, "mgr");
  assert.equal(nav.navItems[0].key, "home");
  assert.equal(nav.navItems[0].overview, true);
  assert.equal(nav.navItems[0].label, "v63:home");
  assert.equal(nav.navItems.find((i) => i.key === "clients")?.href, "/spaces/crm1/customers");
  assert.deepEqual(
    shellBottomTabs(nav).map((t) => t.key),
    // OGS-294: không còn Lịch; Quản lý kinh doanh mặc định không có Xem Dự án → 4 mục.
    ["home", "tasks", "clients", "notifications"],
  );
  assert.equal(shellBottomTabs(nav).find((t) => t.key === "clients")?.href, "/spaces/crm1/customers");
});

// ---------- OGS-384: mục General ----------

const GEN = { id: "gen1", name: "General", type: "SIMPLE", key: "GEN" };

test("OGS-384 + OGS-443: menu V6.3 — thành viên GEN thấy General cuối nhóm nghiệp vụ (trước Company Hub), mở thẳng space GEN; thanh dưới không đổi", () => {
  for (const role of ["ceo", "mgr", "staff", "fin", "ppl", "finppl"] as const) {
    const grants = new Set<PermissionKey>(V63_ROLE_GRANTS[`v63_${role}`]);
    const has = (p: PermissionKey) => grants.has(p);
    const nav = buildShellNav(input({ v63Roles: [role], has, spaces: [...spaces, GEN] }));
    const keys = nav.navItems.map((i) => i.key);
    assert.equal(keys[keys.indexOf("company-hub") - 1], "general", role);
    const item = nav.navItems.find((i) => i.key === "general")!;
    assert.equal(item.href, "/spaces/gen1", role);
    assert.equal(item.label, "v63:general", role);
    assert.notEqual(item.group, nav.navItems.find((i) => i.key === "tasks")!.group, role);
    assert.equal(item.group, nav.navItems[keys.indexOf("general") - 1].group, role);
    const without = buildShellNav(input({ v63Roles: [role], has, spaces }));
    assert.deepEqual(shellBottomTabs(nav), shellBottomTabs(without), role);
  }
});

test("OGS-329 + OGS-443: tài khoản nhiều vai (Tài chính + Quản lý kinh doanh) thấy General đúng 1 lần, ngay dưới Vận hành thương mại", () => {
  const grants = new Set<PermissionKey>([...V63_ROLE_GRANTS.v63_fin, ...V63_ROLE_GRANTS.v63_mgr, ...V63_MGR_EXTRA_GRANTS]);
  const nav = buildShellNav(input({ v63Roles: ["mgr", "fin"], has: (p) => grants.has(p), spaces: [...spaces, GEN] }));
  const keys = nav.navItems.map((i) => i.key);
  assert.equal(keys.filter((k) => k === "general").length, 1);
  assert.equal(keys[keys.indexOf("commerce") + 1], "general");
  assert.equal(nav.navItems.find((i) => i.key === "general")?.href, "/spaces/gen1");
});

test("OGS-384: không phải thành viên GEN (kể cả Admin thấy space qua quyền hệ thống) → không có mục General ở cả 2 menu", () => {
  const all = () => true;
  for (const list of [spaces, [...spaces, { ...GEN, member: false }], [...spaces, { ...GEN, type: "CRM" }]]) {
    assert.ok(!buildShellNav(input({ v63Roles: ["ceo"], has: all, spaces: list })).navItems.some((i) => i.key === "general"));
    assert.ok(!buildShellNav(input({ spaces: list })).navItems.some((i) => i.key === "general"));
  }
});

test("OGS-384: menu cũ — General ngay sau 02, mở thẳng space GEN, 01/02 giữ nguyên; thanh dưới cũ không đổi", () => {
  const nav = buildShellNav(input({ spaces: [...spaces, GEN] }));
  const keys = nav.navItems.map((i) => i.key);
  assert.equal(keys[keys.indexOf("projects") + 1], "general");
  const item = nav.navItems.find((i) => i.key === "general")!;
  assert.deepEqual(item, { key: "general", num: null, label: "old:general", href: "/spaces/gen1" });
  const before = buildShellNav(input({}));
  assert.deepEqual(nav.navItems.filter((i) => i.key !== "general"), before.navItems);
  assert.deepEqual(shellBottomTabs(nav), shellBottomTabs(before));
});
