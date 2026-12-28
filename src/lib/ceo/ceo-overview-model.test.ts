// node:test — chạy: node --import tsx --test src/lib/ceo/ceo-overview-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CEO_CASH_PATH,
  CEO_LIST_PATH,
  ceoCrumbSteps,
  ceoLegacyRedirect,
  ceoListFilterLabel,
  isCeoCardList,
  resolveCeoTab,
} from "@/lib/ceo/ceo-overview-model";

const root = process.cwd();

test("OGS-337: tab theo ?tab= (mặc định Mục tiêu); key cũ ops / attendance → cash / people; link cũ chỉ có bộ lọc tháng → cash", () => {
  assert.equal(resolveCeoTab({}), "goals");
  assert.equal(resolveCeoTab({ tab: "clients" }), "clients");
  assert.equal(resolveCeoTab({ tab: "radar" }), "radar");
  assert.equal(resolveCeoTab({ tab: "ops", month: "2026-12" }), "cash");
  assert.equal(resolveCeoTab({ tab: "attendance" }), "people");
  assert.equal(resolveCeoTab({ from: "2026-12-01", to: "2026-12-31", team: "t1" }), "cash");
  assert.equal(resolveCeoTab({ month: "2026-11" }), "cash");
  assert.equal(resolveCeoTab({ year: "2026" }), "cash");
  assert.equal(resolveCeoTab({ tab: "goals", month: "2026-11" }), "goals");
  assert.equal(resolveCeoTab({ tab: "xyz" }), "goals");
  assert.equal(resolveCeoTab({ tab: ["clients", "ops"] }), "clients");
  // Kỳ chung (?ky=) không phải bộ lọc của tab Dòng tiền → vẫn tab mặc định.
  assert.equal(resolveCeoTab({ ky: "2026-ytd" }), "goals");
});

test("OGS-337 AC2: link cũ đổi URL sang tab mới, giữ các tham số khác; link mới → không đổi", () => {
  assert.equal(ceoLegacyRedirect({ tab: "ops" }), "/ceo?tab=cash");
  assert.equal(ceoLegacyRedirect({ tab: "ops", month: "2026-11", card: "receivable" }), "/ceo?tab=cash&month=2026-11&card=receivable");
  assert.equal(ceoLegacyRedirect({ tab: "attendance" }), "/ceo?tab=people");
  assert.equal(ceoLegacyRedirect({ month: "2026-11" }), "/ceo?tab=cash&month=2026-11");
  assert.equal(ceoLegacyRedirect({ from: "2026-12-01", to: "2026-12-31" }), "/ceo?tab=cash&from=2026-12-01&to=2026-12-31");
  for (const p of [{}, { tab: "cash" }, { tab: "people" }, { tab: "radar", ky: "2026-q2" }, { ky: "2026" }, { tab: "xyz" }, { tab: "toString" }]) {
    assert.equal(ceoLegacyRedirect(p), null, JSON.stringify(p));
  }
  // Trang chuyển link cũ SAU cổng quyền (người không phải CEO nhận 403, không bị chuyển).
  const page = readFileSync(join(root, "src/app/(dashboard)/ceo/page.tsx"), "utf8");
  const gate = page.indexOf("if (!(await canUseCeoRadar(session))) forbidden();");
  assert.ok(gate > 0 && page.indexOf("redirect(legacy)") > gate);
});

test("OGS-337 AC2: /ceo/list chuyển về tab Dòng tiền & Công nợ; trang danh sách cũ + Xuất CSV đã bỏ", () => {
  assert.equal(CEO_LIST_PATH, "/ceo/list");
  assert.equal(CEO_CASH_PATH, "/ceo?tab=cash");
  const src = readFileSync(join(root, "src/app/(dashboard)/ceo/list/page.tsx"), "utf8");
  assert.match(src, /redirect\(CEO_CASH_PATH\)/);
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

test("breadcrumb: danh sách mở từ thẻ của tab Dòng tiền & Công nợ có nhãn ngắn theo thẻ (link cũ ?tab=ops vẫn nhận)", () => {
  const p = (s: string) => new URLSearchParams(s);
  assert.equal(isCeoCardList("/ceo", p("tab=cash&month=2026-12&card=receivable")), true);
  assert.equal(isCeoCardList("/ceo", p("tab=ops&month=2026-12&card=receivable")), true);
  assert.equal(isCeoCardList("/ceo", p("tab=cash&month=2026-12")), false);
  assert.equal(isCeoCardList("/ceo", p("tab=clients&card=value")), false);
  assert.equal(ceoListFilterLabel(p("card=receivable")), "Còn phải thu");
  assert.equal(ceoListFilterLabel(p("card=overdue")), null);
});

test("OGS-231: breadcrumb của khung ở /ceo — Tổng quan CEO › tab (› thẻ của tab Dòng tiền), link tab giữ tháng + trạng thái", () => {
  assert.deepEqual(ceoCrumbSteps({}), [{ kind: "tab", tab: "goals", href: "/ceo" }]);
  assert.deepEqual(ceoCrumbSteps({ tab: "people" }), [{ kind: "tab", tab: "people", href: "/ceo?tab=people" }]);
  assert.deepEqual(ceoCrumbSteps({ tab: "radar" }), [{ kind: "tab", tab: "radar", href: "/ceo?tab=radar" }]);
  assert.deepEqual(ceoCrumbSteps({ tab: "cash" }), [{ kind: "tab", tab: "cash", href: "/ceo?tab=cash" }]);
  assert.deepEqual(ceoCrumbSteps({ tab: "cash", month: "2026-12", status: "SIGNED", card: "receivable" }), [
    { kind: "tab", tab: "cash", href: "/ceo?tab=cash&ky=2026-12&status=SIGNED" },
    { kind: "card", card: "receivable" },
  ]);
  assert.deepEqual(ceoCrumbSteps({ tab: "cash", status: "SIGNED" }), [{ kind: "tab", tab: "cash", href: "/ceo?tab=cash&status=SIGNED" }]);
  // Link cũ (?month= không có ?tab=) là tab Dòng tiền; thẻ lạ bỏ qua.
  // OGS-340: link cũ ?month= / ?year= → link tab mang ?ky= tương ứng (kỳ chung).
  assert.deepEqual(ceoCrumbSteps({ month: "2026-11", card: "overdue" }), [{ kind: "tab", tab: "cash", href: "/ceo?tab=cash&ky=2026-11" }]);
  assert.deepEqual(ceoCrumbSteps({ tab: "cash", year: "2026", card: "value" }), [
    { kind: "tab", tab: "cash", href: "/ceo?tab=cash&ky=2026" },
    { kind: "card", card: "value" },
  ]);
  assert.deepEqual(ceoCrumbSteps({ tab: "cash", ky: "2026-q2", card: "spent" }), [
    { kind: "tab", tab: "cash", href: "/ceo?tab=cash&ky=2026-q2" },
    { kind: "card", card: "spent" },
  ]);
});
