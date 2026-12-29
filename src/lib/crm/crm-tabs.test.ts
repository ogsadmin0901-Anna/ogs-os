// node:test — chạy: node --import tsx --test src/lib/crm/crm-tabs.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ALL_SALES_PERMISSIONS } from "@/lib/sales/permissions";
import { CRM_MENU_ITEMS, WEB_ONLY_CRM_TABS, crmMenu, hiddenSalesTabs } from "@/lib/crm/crm-tabs";

test("CRM lõi: không ẩn tab nào theo quyền; đủ 7 mục (OGS-237 bỏ Chiến dịch, OGS-238 bỏ Cài đặt), đúng nhóm và thứ tự", () => {
  assert.deepEqual(hiddenSalesTabs([...ALL_SALES_PERMISSIONS]), []);
  assert.deepEqual(hiddenSalesTabs(null), []);
  for (const permissions of [[...ALL_SALES_PERMISSIONS], null]) {
    const menu = crmMenu(permissions);
    assert.deepEqual(
      menu.map((g) => [g.label, g.items.map((i) => i.label)]),
      [
        ["Khách hàng", ["Khách hàng", "Timeline"]],
        ["Bán hàng", ["Tình trạng KH", "Sheets"]],
        ["Khác", ["Backlog", "Dashboard", "Tìm kiếm"]],
      ],
    );
    assert.equal(menu.flatMap((g) => g.items).length, 7);
    // OGS-238: menu app không còn mục Cài đặt (cài đặt space mở từ Hệ thống → Không gian trên Web).
    assert.equal(menu.flatMap((g) => g.items).some((i) => i.key === "settings" || i.webPath === "/settings"), false);
  }
});

test("không còn mục Bán hàng / club / kho / tài chính", () => {
  const keys = CRM_MENU_ITEMS.map((i) => i.key);
  for (const gone of ["clubs", "partners", "orders", "agent-sales", "debts", "cashbook", "accounting", "inventory", "suppliers", "reports"]) {
    assert.ok(!keys.includes(gone), gone);
  }
});

test("chỉ Khách hàng + Tình trạng KH (/pipeline) có màn trong app", () => {
  assert.deepEqual(
    CRM_MENU_ITEMS.filter((i) => i.native).map((i) => i.key),
    ["customers", "pipeline"],
  );
});

test("đường dẫn menu app khớp đúng bộ tab CRM của Web (space-tab-nav.tsx), trừ tab chỉ có trên Web", () => {
  const src = readFileSync(join(process.cwd(), "src/components/spaces/space-tab-nav.tsx"), "utf8");
  const crmBlock = src.slice(src.indexOf("CRM: ["), src.indexOf("],", src.indexOf("CRM: [")));
  const webSuffixes = [...crmBlock.matchAll(/suffix: "([^"]*)"/g)].map((m) => m[1]);
  assert.equal(webSuffixes.length, CRM_MENU_ITEMS.length + WEB_ONLY_CRM_TABS.length);
  for (const s of WEB_ONLY_CRM_TABS) assert.ok(webSuffixes.includes(s), `${s} phải có trên thanh tab Web`);
  assert.deepEqual(CRM_MENU_ITEMS.map((i) => i.webPath).sort(), webSuffixes.filter((s) => !WEB_ONLY_CRM_TABS.includes(s)).sort());
});

test("thanh tab space CRM không còn mục Kanban khách hàng (EXC-2191, OGS-16 — đã bỏ Kanban)", () => {
  const src = readFileSync(join(process.cwd(), "src/components/spaces/space-tab-nav.tsx"), "utf8");
  const crmBlock = src.slice(src.indexOf("CRM: ["), src.indexOf("],", src.indexOf("CRM: [")));
  const webSuffixes = [...crmBlock.matchAll(/suffix: "([^"]*)"/g)].map((m) => m[1]);
  assert.ok(webSuffixes.includes("/customers"));
  assert.ok(!webSuffixes.includes("/customer-kanban"));
  assert.ok(!crmBlock.includes("Kanban khách hàng\""));
  assert.ok(!CRM_MENU_ITEMS.some((i) => i.webPath === "/customer-kanban"));
});

test("OGS-381: menu CRM cho app chỉ có ở space Clients — space FIN / space CRM khác trả rỗng", () => {
  assert.deepEqual(crmMenu(null, { type: "CRM", key: "FIN" }), []);
  assert.deepEqual(crmMenu(null, { type: "CRM", key: "PEP" }), []);
  assert.deepEqual(crmMenu(null, { type: "SCRUM", key: "OGS" }), []);
  assert.deepEqual(crmMenu(null, { type: "CRM", key: "CRM" }), crmMenu(null));
});
