import { test } from "node:test";
import assert from "node:assert/strict";
import { spaceEntryHref, visibleAppNav, type AppNavAccess } from "@/lib/app-shell/app-nav-model";
import { mobileTabs } from "@/lib/app-shell/shell-ux-model";
import { V63_ROLE_GRANTS, type PermissionKey } from "@/lib/rbac/catalog";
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
