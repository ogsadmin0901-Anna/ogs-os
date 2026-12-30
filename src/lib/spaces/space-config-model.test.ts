import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SYSTEM_SPACES_HREF, spaceSettingsHref, spaceViName, systemSpaceRows } from "./space-config-model";
import { activeAppNavKey, bannerFor, isSpaceSettingsPath, spaceEntryHref } from "@/lib/app-shell/app-nav-model";
import { activeV63NavKey, isClientsPath } from "@/lib/app-shell/v63-nav-model";

// OGS-238: Cài đặt không gian chuyển vào Hệ thống → Không gian (mọi space, cả Nhân sự); trang Khách hàng mở đúng Clients, không còn ô
// "Không gian: …" (trang Dự án giữ ô này).

const read = (file: string) => readFileSync(join(process.cwd(), file), "utf8");

test("AC1: danh sách gồm mọi space trong dữ liệu (tên VI + mã + số thành viên), Khách hàng · Tài chính · Nhân sự đứng đầu", () => {
  const rows = systemSpaceRows([
    { id: "ogs", name: "OGS OS", key: "OGS", type: "SCRUM", memberCount: 12 },
    { id: "pep", name: "People", key: "PEP", type: "HR_FIN", memberCount: 2 },
    { id: "old", name: "Discovery cũ", key: "DIS", type: "DISCOVERY", memberCount: 1 },
    { id: "fin", name: "Finance", key: "FIN", type: "CRM", memberCount: 3 },
    { id: "crm", name: "Clients", key: "CRM", type: "CRM", memberCount: 8 },
    { id: "abc", name: "An Bình", key: "ABC", type: "SCRUM", memberCount: null },
  ]);
  assert.deepEqual(rows.map((r) => [r.name, r.key, r.memberCount]), [
    ["Khách hàng", "CRM", 8],
    ["Tài chính", "FIN", 3],
    ["Nhân sự", "PEP", 2],
    ["An Bình", "ABC", null],
    ["OGS OS", "OGS", 12],
  ]);
  // Space loại đã ngừng (DISCOVERY) không hiện; tên đặt chỉ kèm khi khác tên VI.
  assert.equal(rows.some((r) => r.key === "DIS"), false);
  assert.equal(rows[0].storedName, "Clients");
  assert.equal(rows[4].storedName, null);
  assert.equal(rows[2].href, "/spaces/pep/settings");
  assert.deepEqual(systemSpaceRows([]), []);
});

test("spaceViName: theo mã (không phân biệt hoa thường), space khác giữ tên đặt", () => {
  assert.equal(spaceViName({ key: "pep", name: "People" }), "Nhân sự");
  assert.equal(spaceViName({ key: "FIN", name: "Finance" }), "Tài chính");
  assert.equal(spaceViName({ key: "OGS", name: "OGS OS" }), "OGS OS");
  assert.equal(spaceSettingsHref("x1"), "/spaces/x1/settings");
  assert.equal(SYSTEM_SPACES_HREF, "/data-hub?tab=spaces");
});

test("Trang cài đặt space thuộc mục Hệ thống (cả menu cũ lẫn menu V6.3), không thuộc Khách hàng", () => {
  const spaces = [{ id: "crm1", name: "Clients", type: "CRM", key: "CRM" }];
  for (const path of ["/spaces/crm1/settings", "/spaces/crm1/settings/roles", "/spaces/zzz/settings/menu"]) {
    assert.equal(isSpaceSettingsPath(path), true, path);
    assert.equal(activeAppNavKey(path, "", spaces), "data-hub", path);
    assert.equal(activeV63NavKey(path, "", spaces), "data-hub", path);
    assert.equal(isClientsPath(path, spaces), false, path);
    assert.equal(bannerFor(path, "", spaces, "Ogs OS").title, "Hệ thống", path);
  }
  for (const path of ["/spaces/crm1/customers", "/spaces/new", "/settings", "/spaces/crm1/settingsx", "/spaces/crm1"]) {
    assert.equal(isSpaceSettingsPath(path), false, path);
  }
  assert.equal(activeAppNavKey("/spaces/crm1/customers", "", spaces), "crm");
});

test("AC6: menu Khách hàng mở space mã CRM (Clients); không có mã CRM → space CRM đầu tiên như trước", () => {
  const withClients = [
    { id: "fin", name: "Finance", type: "CRM", key: "FIN" },
    { id: "clients", name: "Clients", type: "CRM", key: "crm" },
  ];
  assert.equal(spaceEntryHref("crm", withClients), "/spaces/clients/customers");
  const noClients = [
    { id: "fin", name: "Finance", type: "CRM", key: "FIN" },
    { id: "other", name: "Khác", type: "CRM" },
  ];
  // OGS-381: space FIN không còn trang Khách hàng riêng → bỏ qua FIN, lấy space CRM (khung Clients) đầu tiên.
  assert.equal(spaceEntryHref("crm", noClients), "/spaces/other/customers");
  assert.equal(spaceEntryHref("crm", [noClients[0]]), "/crm");
  assert.equal(spaceEntryHref("crm", []), "/crm");
});

test("AC6 / AC9: ô \"Không gian: …\" chỉ còn ở Dự án & Công việc, không còn ở Khách hàng", () => {
  const src = read("src/components/os/route-banner.tsx");
  assert.match(src, /const key = navKey === "projects" \? navKey : null;/);
  assert.doesNotMatch(src, /navKey === "crm"/);
});

test("AC4: tab Không gian chỉ CEO (OGS-257 — cả trang Hệ thống chỉ CEO V6.3); trang cài đặt space giữ CEO / Admin", () => {
  const page = read("src/app/(dashboard)/data-hub/page.tsx");
  assert.match(page, /err\.message === DATA_HUB_DENIED\) forbidden\(\);/);
  assert.match(read("src/lib/spaces/space-config-server.ts"), /await requireSystemCeo\(\);/);
  const layout = read("src/app/(dashboard)/spaces/[spaceId]/settings/layout.tsx");
  assert.match(layout, /if \(!\(await isSpaceConfigAdmin\(session\)\)\) forbidden\(\);/);
  // Layout space không chặn theo thành viên ở trang cài đặt (CEO không là thành viên People vẫn vào được cài đặt People).
  const spaceLayout = read("src/app/(dashboard)/spaces/[spaceId]/layout.tsx");
  assert.match(spaceLayout, /if \(!access && !settingsPage\) \{/);
  assert.match(spaceLayout, /return <SpaceUnavailable spaceId=\{spaceId\} \/>;\n  \}/);
});

test("AC2 / AC3: CEO qua ở phần cấu hình + thành viên; quyền xem việc không đổi", () => {
  const authz = read("src/lib/authz.ts");
  // Lối CEO chỉ nằm trong các hàm *SpaceConfig*; readableSpaceOf (gốc của assertSpaceAccess / getSpaceAccess) vẫn chỉ Admin hệ thống.
  const readable = authz.slice(authz.indexOf("async function readableSpaceOf"), authz.indexOf("export function allowedSpaceWhere"));
  assert.doesNotMatch(readable, /isSpaceConfigAdmin|can\(/);
  assert.doesNotMatch(read("src/lib/work-item-access.ts"), /SpaceConfig/);
  // Thành viên & vai trò, cấu hình: requireSpaceManager → assertSpaceConfigAccess.
  assert.match(read("src/lib/space-access.ts"), /return requireSpaceConfig\(spaceId, "manage"\);/);
  const roles = read("src/actions/space-roles.ts");
  assert.doesNotMatch(roles, /requireSpaceAccess\(/);
  assert.equal((roles.match(/await requireSpaceManager\(spaceId\)/g) ?? []).length, 7);
});
