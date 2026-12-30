// node:test — chạy: node --import tsx --test src/lib/crm/brand-page-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BRAND_LIVE_TABS,
  BRAND_TABS,
  brandBudgetSheet,
  brandContractProjectIds,
  brandFlow,
  brandPageHref,
  canReviseQuote,
  isBrandTab,
  preSignMilestone,
  quoteApprovalDone,
  quoteTurn,
  resolveBrandTab,
  splitBrandTasks,
  visibleBrandTabs,
  type BrandViewer,
  type BudgetSheetPlanSource,
  type FlowAnnexFact,
  type FlowQuoteFact,
  type QuoteTurnAbilities,
} from "./brand-page-model";
import type { WorkViewScope } from "@/lib/tasks/work-view-model";

const limited = (...groups: ("finance" | "people" | "manager" | "staff")[]): WorkViewScope => ({
  kind: "limited",
  userId: "u1",
  groups,
  clientTeamIds: [],
  internalTeamIds: [],
  ownTeamId: null,
});

const CEO: BrandViewer = { scope: { kind: "all" }, commerceView: true, annexView: true };
const MGR: BrandViewer = { scope: limited("manager"), commerceView: true, annexView: false };
const STAFF: BrandViewer = { scope: limited("staff"), commerceView: true, annexView: false };
const FIN: BrandViewer = { scope: limited("finance"), commerceView: true, annexView: true };
const PPL: BrandViewer = { scope: limited("people"), commerceView: false, annexView: false };

const keys = (v: BrandViewer) => visibleBrandTabs(v).map((t) => t.key);
const stateOf = (v: BrandViewer, key: string) => visibleBrandTabs(v).find((t) => t.key === key)?.state ?? null;

test("9 tab đúng thứ tự Mockup V6.3 + tab thứ 10 Mục tiêu GMV/NMV (OGS-213) + tab thứ 11 Vận hành sàn (OGS-215)", () => {
  assert.deepEqual(
    [...BRAND_TABS],
    ["overview", "brief", "pre-contract", "quotes", "pre-sign", "annexes", "plan-budget", "projects", "commerce", "sales-target", "ops"],
  );
  assert.deepEqual(keys(CEO), [...BRAND_TABS], "CEO thấy đủ 11 tab");
  assert.ok(visibleBrandTabs(CEO).every((t) => t.state === "open"));
  assert.deepEqual(
    [...BRAND_LIVE_TABS],
    ["overview", "brief", "pre-contract", "quotes", "pre-sign", "annexes", "plan-budget", "sales-target", "ops"],
    "OGS-211: tab 1, 3, 4, 5, 6, 7 có nội dung; OGS-199: Brief đề xuất; OGS-213: Mục tiêu GMV/NMV; OGS-215: Vận hành sàn; Dự án, Vận hành thương mại vẫn Đang xây dựng",
  );
});

test("Vận hành sàn (OGS-215): CEO / Manager / Staff thấy; Finance, People không thấy", () => {
  assert.equal(stateOf(CEO, "ops"), "open");
  assert.equal(stateOf(MGR, "ops"), "open");
  assert.equal(stateOf(STAFF, "ops"), "open");
  assert.equal(stateOf(FIN, "ops"), null);
  assert.equal(stateOf(PPL, "ops"), null);
});

test("Brief đề xuất: CEO / Manager / Staff mở được; Finance, People thấy tab khoá", () => {
  assert.equal(stateOf(CEO, "brief"), "open");
  assert.equal(stateOf(MGR, "brief"), "open");
  assert.equal(stateOf(STAFF, "brief"), "open");
  assert.equal(stateOf(FIN, "brief"), "locked");
  assert.equal(stateOf(PPL, "brief"), "locked");
  assert.equal(stateOf({ ...FIN, scope: limited("finance", "staff") }, "brief"), "open", "nhiều vai → hợp quyền");
});

test("Vận hành thương mại: cùng luật hồ sơ khách — Finance không thấy, thiếu commerce.view không thấy", () => {
  assert.ok(keys(MGR).includes("commerce"));
  assert.ok(keys(STAFF).includes("commerce"));
  assert.ok(!keys(FIN).includes("commerce"), "Finance không thấy tab");
  assert.ok(!keys(PPL).includes("commerce"));
  assert.ok(!keys({ ...MGR, commerceView: false }).includes("commerce"));
  assert.equal(keys(FIN).length, 8);
});

test("Mục tiêu GMV/NMV (OGS-213): CEO / Manager / Staff mở; Finance, People không thấy tab", () => {
  assert.equal(stateOf(CEO, "sales-target"), "open");
  assert.equal(stateOf(MGR, "sales-target"), "open");
  assert.equal(stateOf(STAFF, "sales-target"), "open");
  assert.equal(stateOf(FIN, "sales-target"), null, "Finance: ẩn hẳn");
  assert.equal(stateOf(PPL, "sales-target"), null, "People: ẩn hẳn");
  assert.equal(resolveBrandTab("sales-target", visibleBrandTabs(FIN)), "overview");
  assert.equal(resolveBrandTab("sales-target", visibleBrandTabs(MGR)), "sales-target");
});

test("Phụ lục & PRJ: ai xem được phụ lục ở Tài chính thì mở; người khác thấy tab khoá", () => {
  assert.equal(stateOf(CEO, "annexes"), "open");
  assert.equal(stateOf(FIN, "annexes"), "open");
  assert.equal(stateOf(MGR, "annexes"), "locked");
  assert.equal(stateOf(STAFF, "annexes"), "locked");
  assert.equal(stateOf(PPL, "annexes"), "locked");
});

test("?tab= sai, tab khoá, tab ẩn → Tổng quan", () => {
  assert.equal(resolveBrandTab(undefined, visibleBrandTabs(CEO)), "overview");
  assert.equal(resolveBrandTab("xyz", visibleBrandTabs(CEO)), "overview");
  assert.equal(resolveBrandTab("quotes", visibleBrandTabs(CEO)), "quotes");
  assert.equal(resolveBrandTab(["annexes", "quotes"], visibleBrandTabs(FIN)), "annexes");
  assert.equal(resolveBrandTab("brief", visibleBrandTabs(FIN)), "overview", "tab khoá");
  assert.equal(resolveBrandTab("annexes", visibleBrandTabs(MGR)), "overview", "tab khoá");
  assert.equal(resolveBrandTab("commerce", visibleBrandTabs(FIN)), "overview", "tab ẩn");
  assert.equal(resolveBrandTab("constructor", visibleBrandTabs(CEO)), "overview");
});

test("isBrandTab / brandPageHref", () => {
  assert.ok(isBrandTab("plan-budget"));
  assert.ok(!isBrandTab("toString"));
  assert.equal(brandPageHref("s1", "c1", "b1"), "/spaces/s1/customers/c1/brands/b1");
  assert.equal(brandPageHref("s1", "c1", "b1", "quotes"), "/spaces/s1/customers/c1/brands/b1?tab=quotes");
});

// ---------- OGS-211 ----------

const q = (version: number, status: FlowQuoteFact["status"]): FlowQuoteFact => ({ version, status });
const a = (status: FlowAnnexFact["status"]): FlowAnnexFact => ({ status });
const doneList = (f: ReturnType<typeof brandFlow>) => Object.entries(f.done).filter(([, v]) => v).map(([k]) => k);

test("Luồng ra tiền: chạy đủ 7 bước — Bước hiện tại và dấu ✓ cập nhật đúng từng bước", () => {
  const run = (quotes: FlowQuoteFact[], annexes: FlowAnnexFact[] = [], projectCount = 0) => brandFlow({ quotes, annexes, projectCount });
  let f = run([]);
  assert.equal(f.stage, "no-quote");
  assert.equal(f.latestVersion, null);
  assert.equal(f.current, "brief");
  assert.deepEqual(doneList(f), []);

  f = run([q(1, "DRAFT")]);
  assert.equal(f.stage, "quote-pending", "có báo giá (giả định G3) → bước 1 xong, Báo giá chờ duyệt");
  assert.deepEqual(doneList(f), ["brief"]);
  assert.equal(run([q(1, "PENDING_MANAGER")]).stage, "quote-pending");
  assert.equal(run([q(1, "PENDING_CEO")]).stage, "quote-pending");

  f = run([q(1, "CEO_APPROVED")]);
  assert.equal(f.stage, "quote-approved");
  assert.equal(f.current, "quote-sent");

  f = run([q(1, "SUPERSEDED"), q(2, "SENT")]);
  assert.equal(f.stage, "awaiting-confirm");
  assert.equal(f.latestVersion, 2);
  assert.equal(f.confirmed, false);

  f = run([q(1, "SUPERSEDED"), q(2, "CONFIRMED")]);
  assert.equal(f.stage, "awaiting-prj", "OGS-368: khách xác nhận xong → chờ cấp PRJ (không chờ phụ lục)");
  assert.equal(f.confirmed, true);
  assert.equal(f.current, "prj-issued");

  f = run([q(2, "CONFIRMED")], [a("NOT_STARTED")], 1);
  assert.equal(f.stage, "drafting-annex");
  assert.equal(f.current, "annex-approved");
  assert.equal(run([q(2, "CONFIRMED")], [a("DRAFTING")], 1).stage, "drafting-annex");

  f = run([q(2, "CONFIRMED")], [{ status: "DRAFTING", ceoApproved: true }], 1);
  assert.equal(f.stage, "annex-awaiting-sign");
  assert.equal(f.current, "annex-signed");
  assert.equal(run([q(2, "CONFIRMED")], [a("WAITING_SIGN")], 1).stage, "annex-awaiting-sign");

  f = run([q(2, "CONFIRMED")], [a("SIGNED")], 1);
  assert.equal(f.stage, "annex-signed");
  assert.equal(f.current, null);
  assert.deepEqual(doneList(f), ["brief", "quote-approved", "quote-sent", "quote-confirmed", "prj-issued", "annex-approved", "annex-signed"]);
  assert.equal(run([q(2, "CONFIRMED")], [a("NOT_APPLICABLE")], 1).stage, "annex-signed", "Không áp dụng = xong phần phụ lục");
});

test("Luồng ra tiền: bước sau chỉ xong khi bước trước xong", () => {
  // Phụ lục đã ký nhưng khách chưa xác nhận báo giá → dừng ở bước xác nhận.
  const f = brandFlow({ quotes: [q(1, "SENT")], annexes: [a("SIGNED")], projectCount: 0 });
  assert.equal(f.stage, "awaiting-confirm");
  assert.ok(!f.done["annex-signed"]);
  // Phụ lục đã ký nhưng chưa có PRJ → dừng ở Cấp PRJ.
  const noPrj = brandFlow({ quotes: [q(1, "CONFIRMED")], annexes: [a("SIGNED")], projectCount: 0 });
  assert.equal(noPrj.stage, "awaiting-prj");
  assert.ok(!noPrj.done["annex-signed"]);
  // Thứ tự đầu vào không ảnh hưởng: bản mới nhất = số phiên bản lớn nhất.
  assert.equal(brandFlow({ quotes: [q(3, "DRAFT"), q(1, "SUPERSEDED"), q(2, "SUPERSEDED")], annexes: [], projectCount: 0 }).latestVersion, 3);
});

test("Chia việc tab 3 / tab 5 theo giờ lưu xác nhận hợp lệ đầu tiên", () => {
  const at = (iso: string) => new Date(iso);
  assert.equal(preSignMilestone([]), null);
  assert.equal(preSignMilestone([{ result: "WRONG_VERSION", createdAt: at("2026-12-01T00:00:00Z") }]), null, "chỉ tính xác nhận hợp lệ");
  const m = preSignMilestone([
    { result: "VALID", createdAt: at("2026-12-10T03:00:00Z") },
    { result: "VALID", createdAt: at("2026-12-05T03:00:00Z") },
    { result: "WRONG_VERSION", createdAt: at("2026-12-01T03:00:00Z") },
  ]);
  assert.equal(m?.toISOString(), "2026-12-05T03:00:00.000Z");
  const tasks = [
    { id: "t1", createdAt: at("2026-12-04T00:00:00Z") },
    { id: "t2", createdAt: at("2026-12-05T03:00:00Z") },
    { id: "t3", createdAt: at("2026-12-06T00:00:00Z") },
  ];
  const split = splitBrandTasks(tasks, m);
  assert.deepEqual(split.preContract.map((t) => t.id), ["t1"]);
  assert.deepEqual(split.preSign.map((t) => t.id), ["t2", "t3"], "việc tạo đúng mốc vào tab 5");
  const none = splitBrandTasks(tasks, null);
  assert.deepEqual(none.preContract.map((t) => t.id), ["t1", "t2", "t3"], "chưa có xác nhận → mọi việc ở tab 3");
  assert.deepEqual(none.preSign, []);
});

test("Hợp đồng theo Nhãn: PRJ cấp từ Nhãn này + dự án của khách chưa gắn Nhãn; bỏ PRJ của Nhãn khác", () => {
  assert.deepEqual(
    brandContractProjectIds([
      { id: "p-this", issued: true, fromBrand: true },
      { id: "p-other", issued: true, fromBrand: false },
      { id: "p-old", issued: false, fromBrand: false },
    ]),
    ["p-this", "p-old"],
  );
  assert.deepEqual(brandContractProjectIds([]), []);
});

const ABILITY = (over: Partial<QuoteTurnAbilities> = {}): QuoteTurnAbilities => ({
  submit: false,
  "mgr-approve": false,
  "ceo-approve": false,
  send: false,
  confirm: false,
  ...over,
});
const CEO_CAN = ABILITY({ submit: true, "mgr-approve": true, "ceo-approve": true, send: true, confirm: true });
const MGR_CAN = ABILITY({ submit: true, "mgr-approve": true, send: true, confirm: true });
const STAFF_CAN = ABILITY({ submit: true, send: true });

test("Báo giá: nút theo vai và dòng chờ khi không đúng lượt", () => {
  assert.deepEqual(quoteTurn("PENDING_MANAGER", MGR_CAN), { kind: "action", action: "mgr-approve" });
  assert.deepEqual(quoteTurn("PENDING_MANAGER", CEO_CAN), { kind: "wait", for: "mgr" }, "CEO không bấm thay Manager — giữ 2 cấp");
  assert.deepEqual(quoteTurn("PENDING_MANAGER", STAFF_CAN), { kind: "wait", for: "mgr" });
  assert.deepEqual(quoteTurn("PENDING_CEO", CEO_CAN), { kind: "action", action: "ceo-approve" });
  assert.deepEqual(quoteTurn("PENDING_CEO", MGR_CAN), { kind: "wait", for: "ceo" });
  for (const can of [CEO_CAN, MGR_CAN, STAFF_CAN]) assert.deepEqual(quoteTurn("CEO_APPROVED", can), { kind: "action", action: "send" });
  assert.deepEqual(quoteTurn("CEO_APPROVED", ABILITY()), { kind: "wait", for: "send" }, "Finance chỉ xem");
  assert.deepEqual(quoteTurn("SENT", MGR_CAN), { kind: "confirm-form" });
  assert.deepEqual(quoteTurn("SENT", CEO_CAN), { kind: "confirm-form" });
  assert.deepEqual(quoteTurn("SENT", STAFF_CAN), { kind: "wait", for: "confirm" }, "Staff không lưu xác nhận");
  assert.deepEqual(quoteTurn("DRAFT", STAFF_CAN), { kind: "action", action: "submit" });
  assert.deepEqual(quoteTurn("CONFIRMED", CEO_CAN), { kind: "done" });
});

test("Báo giá: 4 bước Duyệt và gửi + nút Sửa, tạo v{n+1} chỉ khi chưa gửi khách", () => {
  assert.deepEqual(quoteApprovalDone("PENDING_MANAGER"), { mgr: false, ceo: false, send: false, confirm: false });
  assert.deepEqual(quoteApprovalDone("PENDING_CEO"), { mgr: true, ceo: false, send: false, confirm: false });
  assert.deepEqual(quoteApprovalDone("CEO_APPROVED"), { mgr: true, ceo: true, send: false, confirm: false });
  assert.deepEqual(quoteApprovalDone("SENT"), { mgr: true, ceo: true, send: true, confirm: false });
  assert.deepEqual(quoteApprovalDone("CONFIRMED"), { mgr: true, ceo: true, send: true, confirm: true });
  for (const s of ["DRAFT", "PENDING_MANAGER", "PENDING_CEO", "CEO_APPROVED"] as const) assert.ok(canReviseQuote(s), s);
  for (const s of ["SENT", "CONFIRMED", "SUPERSEDED"] as const) assert.ok(!canReviseQuote(s), s);
});

const PLANS: BudgetSheetPlanSource[] = [
  {
    plan: { id: "pl2", period: "2026-12", status: "APPROVED" },
    budgets: [
      { id: "b1", period: "2026-12", status: "APPROVED", amountLimit: 100, committed: 20, used: 30, project: { code: "PRJ-1", name: "A" } },
      { id: "b2", period: "2026-12", status: "SUBMITTED", amountLimit: 50, committed: 0, used: 10, project: { code: null, name: "B" } },
    ],
  },
  { plan: { id: "pl1", period: "2026-11", status: "APPROVED" }, budgets: [{ id: "b0", period: "2026-11", status: "APPROVED", amountLimit: 999, committed: 0, used: 0, project: null }] },
];

test("Kế hoạch & ngân sách: CEO / Finance có số; 4 ô theo kỳ mới nhất", () => {
  const s = brandBudgetSheet(PLANS, true);
  assert.deepEqual(s.rows.map((r) => `${r.kind}:${r.id}:${r.amount}`), ["plan:pl2:150", "budget:b1:100", "budget:b2:50", "plan:pl1:999", "budget:b0:999"]);
  assert.deepEqual(s.totals, { limit: 150, used: 40, committed: 20, remaining: 90 });
  assert.equal(s.period, "2026-12");
  assert.equal(s.unlocked, false, "còn 1 ngân sách chưa CEO duyệt → việc thuộc kế hoạch vẫn khoá");
  const approved = brandBudgetSheet([{ ...PLANS[0], budgets: PLANS[0].budgets.map((b) => ({ ...b, status: "APPROVED" as const })) }], true);
  assert.equal(approved.unlocked, true);
  const empty = brandBudgetSheet([], true);
  assert.deepEqual(empty.rows, []);
  assert.equal(empty.period, null);
  assert.equal(empty.unlocked, false);
});

test("Kế hoạch & ngân sách: Manager / Staff (không có quyền tiền) — dữ liệu không chứa số tiền, vẫn có hồ sơ và trạng thái", () => {
  const s = brandBudgetSheet(PLANS, false);
  assert.equal(s.rows.length, 5);
  for (const r of s.rows) {
    assert.ok(!("amount" in r), `dòng ${r.key} còn khoá amount`);
    assert.ok(r.status && r.period);
  }
  assert.ok(!("totals" in s), "không có 4 ô số");
  const json = JSON.stringify(s);
  for (const n of ["150", "999", "\"used\"", "committed", "remaining"]) assert.ok(!json.includes(n), `lộ ${n}`);
});
