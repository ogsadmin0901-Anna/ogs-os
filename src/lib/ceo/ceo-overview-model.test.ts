// node:test — chạy: node --import tsx --test src/lib/ceo/ceo-overview-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CEO_LIST_PATH, CEO_OPS_PATH, ceoCrumbSteps, ceoListFilterLabel, isCeoCardList, resolveCeoTab } from "@/lib/ceo/ceo-overview-model";

const root = process.cwd();

test("OGS-190: link cũ không có ?tab= mà mang bộ lọc tab Điều hành → Điều hành; còn lại theo ?tab= (mặc định Mục tiêu)", () => {
  assert.equal(resolveCeoTab({}), "goals");
  assert.equal(resolveCeoTab({ tab: "clients" }), "clients");
  assert.equal(resolveCeoTab({ tab: "ops", month: "2026-12" }), "ops");
  assert.equal(resolveCeoTab({ from: "2026-12-01", to: "2026-12-31", team: "t1" }), "ops");
  assert.equal(resolveCeoTab({ month: "2026-11" }), "ops");
  assert.equal(resolveCeoTab({ year: "2026" }), "ops");
  assert.equal(resolveCeoTab({ tab: "goals", month: "2026-11" }), "goals");
  assert.equal(resolveCeoTab({ tab: "xyz" }), "goals");
  assert.equal(resolveCeoTab({ tab: ["clients", "ops"] }), "clients");
});

test("OGS-190 AC7: /ceo/list chuyển về tab Điều hành; trang danh sách cũ + Xuất CSV đã bỏ", () => {
  assert.equal(CEO_LIST_PATH, "/ceo/list");
  assert.equal(CEO_OPS_PATH, "/ceo?tab=ops");
  const src = readFileSync(join(root, "src/app/(dashboard)/ceo/list/page.tsx"), "utf8");
  assert.match(src, /redirect\(CEO_OPS_PATH\)/);
  for (const gone of [
    "src/actions/ceo-overview.ts",
    "src/lib/ceo/ceo-queries.ts",
    "src/components/ceo/ceo-cards.tsx",
    "src/components/ceo/ceo-list-grid.tsx",
    "src/components/ceo/ceo-list-table.tsx",
    "src/components/ceo/ceo-export-button.tsx",
  ]) {
    assert.equal(existsSync(join(root, gone)), false, gone);
  }
});

test("breadcrumb: danh sách mở từ thẻ của tab Điều hành có nhãn ngắn theo thẻ", () => {
  const p = (s: string) => new URLSearchParams(s);
  assert.equal(isCeoCardList("/ceo", p("tab=ops&month=2026-12&card=receivable")), true);
  assert.equal(isCeoCardList("/ceo", p("tab=ops&month=2026-12")), false);
  assert.equal(isCeoCardList("/ceo", p("tab=clients&card=value")), false);
  assert.equal(ceoListFilterLabel(p("card=receivable")), "Còn phải thu");
  assert.equal(ceoListFilterLabel(p("card=overdue")), null);
});

test("OGS-231: breadcrumb của khung ở /ceo — Tổng quan CEO › tab (› thẻ của tab Điều hành), link tab giữ tháng + trạng thái", () => {
  assert.deepEqual(ceoCrumbSteps({}), [{ kind: "tab", tab: "goals", href: "/ceo" }]);
  assert.deepEqual(ceoCrumbSteps({ tab: "attendance" }), [{ kind: "tab", tab: "attendance", href: "/ceo?tab=attendance" }]);
  assert.deepEqual(ceoCrumbSteps({ tab: "ops" }), [{ kind: "tab", tab: "ops", href: "/ceo?tab=ops" }]);
  assert.deepEqual(ceoCrumbSteps({ tab: "ops", month: "2026-12", status: "SIGNED", card: "receivable" }), [
    { kind: "tab", tab: "ops", href: "/ceo?tab=ops&month=2026-12&status=SIGNED" },
    { kind: "card", card: "receivable" },
  ]);
  assert.deepEqual(ceoCrumbSteps({ tab: "ops", status: "SIGNED" }), [{ kind: "tab", tab: "ops", href: "/ceo?tab=ops&status=SIGNED" }]);
  // Link cũ (?month= không có ?tab=) vẫn là tab Điều hành; thẻ lạ bỏ qua.
  assert.deepEqual(ceoCrumbSteps({ month: "2026-11", card: "overdue" }), [{ kind: "tab", tab: "ops", href: "/ceo?tab=ops&month=2026-11" }]);
  // OGS-240: xem cả năm (?year=) → link tab giữ year=.
  assert.deepEqual(ceoCrumbSteps({ tab: "ops", year: "2026", card: "value" }), [
    { kind: "tab", tab: "ops", href: "/ceo?tab=ops&year=2026" },
    { kind: "card", card: "value" },
  ]);
});
