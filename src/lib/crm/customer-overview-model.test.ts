import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildCustomerOverview,
  canSeeMoney,
  COLLECTED_MONEY_KEYS,
  contractStatusCode,
  contractValueOf,
  customerOverviewDto,
  cutCollectedMoney,
  cutCollectionDetail,
  latestMainContract,
  projectContractStatus,
  type ContractFact,
  type OverviewProjectInput,
} from "./customer-overview-model";
import { CONTRACT_STATUSES } from "@/lib/finance/finance-catalog";
import { V63_ROLE_GRANTS } from "@/lib/rbac/catalog";
import { exportMoneyColumns } from "./customer-excel";

// OGS-170 — ẩn Đã thu / Còn phải thu / Ngân sách theo quyền money.collected.view + công thức Overview.

const [REVIEW, , SIGNED, IN_PROGRESS, , , , CANCELLED] = CONTRACT_STATUSES;

const C = (id: string, over: Partial<ContractFact> = {}): ContractFact => ({
  id,
  kind: "CONTRACT",
  status: SIGNED,
  valueExVat: 100,
  signedDate: null,
  createdAt: "2026-12-01T00:00:00.000Z",
  ...over,
});

// ---------- Quyền theo 5 vai ----------

test("canSeeMoney theo 5 vai V6.3: CEO, Finance có; Manager, Staff, People không; Admin (ALL) có; nhiều vai lấy quyền rộng nhất", () => {
  assert.equal(canSeeMoney(V63_ROLE_GRANTS.v63_ceo), true);
  assert.equal(canSeeMoney(V63_ROLE_GRANTS.v63_fin), true);
  assert.equal(canSeeMoney(V63_ROLE_GRANTS.v63_mgr), false);
  assert.equal(canSeeMoney(V63_ROLE_GRANTS.v63_staff), false);
  assert.equal(canSeeMoney(V63_ROLE_GRANTS.v63_ppl), false);
  assert.equal(canSeeMoney("ALL"), true);
  assert.equal(canSeeMoney(new Set<string>()), false);
  assert.equal(canSeeMoney([...V63_ROLE_GRANTS.v63_mgr, ...V63_ROLE_GRANTS.v63_fin]), true);
  // Manager / Staff vẫn có quyền xem Giá trị HĐ.
  assert.ok(V63_ROLE_GRANTS.v63_mgr.includes("contract.value.view"));
  assert.ok(V63_ROLE_GRANTS.v63_staff.includes("contract.value.view"));
});

test("cutCollectedMoney: không quyền → bỏ hẳn khoá received / outstanding / budget (không trả 0 / null); có quyền → giữ nguyên", () => {
  const row = { contractValue: 500, received: 0, outstanding: 120, budget: null, name: "x" };
  const cut = cutCollectedMoney(row, false);
  for (const key of COLLECTED_MONEY_KEYS) assert.equal(key in cut, false, key);
  assert.deepEqual(cut, { contractValue: 500, name: "x" });
  assert.equal(cutCollectedMoney(row, true), row);
  // Không đổi bản gốc.
  assert.equal(row.received, 0);
  assert.ok("budget" in row);
});

test("cutCollectionDetail (tab Hợp đồng & Thanh toán): không quyền → bỏ cả trạng thái thanh toán, quá hạn, thu thừa, chặng thu", () => {
  const inv = { id: "i1", gross: 110, received: 50, outstanding: 60, daysOverdue: 3, paymentStatus: "Quá hạn", overReceived: false, legs: [{ amount: 50 }] };
  assert.deepEqual(cutCollectionDetail(inv, false), { id: "i1", gross: 110 });
  assert.equal(cutCollectionDetail(inv, true), inv);
});

// ---------- Giá trị HĐ + Status HĐ ----------

test("Giá trị HĐ = tổng valueExVat của HĐ + phụ lục, bỏ HĐ Hủy", () => {
  assert.equal(contractValueOf([]), 0);
  assert.equal(
    contractValueOf([
      C("a", { valueExVat: 1_000_000 }),
      C("b", { kind: "ANNEX", valueExVat: 200_000 }),
      C("c", { status: CANCELLED, valueExVat: 5_000_000 }),
      C("d", { kind: "ANNEX", status: CANCELLED, valueExVat: 7 }),
      C("e", { status: REVIEW, valueExVat: 300 }),
    ]),
    1_200_300,
  );
});

test("Status HĐ = HĐ chính mới nhất (ngày ký, rồi ngày tạo), bỏ phụ lục; chưa có HĐ chính → null", () => {
  assert.equal(projectContractStatus([]), null);
  // Chỉ có phụ lục → không có Status HĐ.
  assert.equal(projectContractStatus([C("p", { kind: "ANNEX", signedDate: "2027-01-01" })]), null);
  // Phụ lục mới hơn không được lấy.
  assert.equal(
    projectContractStatus([
      C("old", { status: SIGNED, signedDate: "2026-10-01" }),
      C("new", { status: IN_PROGRESS, signedDate: "2026-11-15" }),
      C("annex", { kind: "ANNEX", status: CANCELLED, signedDate: "2026-12-20" }),
    ]),
    IN_PROGRESS,
  );
  // Cùng ngày ký → ngày tạo mới hơn thắng.
  assert.equal(
    latestMainContract([
      C("x", { signedDate: "2026-11-01", createdAt: "2026-11-02T00:00:00.000Z" }),
      C("y", { signedDate: "2026-11-01", createdAt: "2026-11-05T00:00:00.000Z" }),
    ])?.id,
    "y",
  );
  // Chưa ký xếp sau HĐ đã ký; 2 HĐ chưa ký → ngày tạo.
  assert.equal(latestMainContract([C("unsigned", { createdAt: "2026-12-10T00:00:00.000Z" }), C("signed", { signedDate: "2026-01-01" })])?.id, "signed");
  assert.equal(
    latestMainContract([C("u1", { createdAt: "2026-12-01T00:00:00.000Z" }), C("u2", { createdAt: "2026-12-02T00:00:00.000Z" })])?.id,
    "u2",
  );
  // HĐ chính mới nhất bị Hủy → Status HĐ là Hủy (1 trong 8 Contract Status).
  assert.equal(projectContractStatus([C("h", { status: CANCELLED, signedDate: "2026-12-01" }), C("k", { signedDate: "2026-06-01" })]), CANCELLED);
  for (const s of CONTRACT_STATUSES) assert.ok(contractStatusCode(s), s);
  assert.equal(contractStatusCode(null), null);
  assert.equal(contractStatusCode("lạ"), null);
});

// ---------- Overview ----------

const P = (id: string, over: Partial<OverviewProjectInput> = {}): OverviewProjectInput => ({
  id,
  code: `PRJ-${id}`,
  name: `Dự án ${id}`,
  spaceId: "s1",
  canOpen: true,
  approvedBudget: null,
  contracts: [],
  received: 0,
  outstanding: 0,
  ...over,
});

function sample(canSee: boolean) {
  return buildCustomerOverview({
    customer: { id: "c1", code: "CUS001", name: "Khách A", spaceId: "crm" },
    canSeeMoney: canSee,
    brands: [
      { id: "b2", name: "Nhãn Z", archived: false, industry: null, channels: [], projectIds: [] },
      { id: "b1", name: "Nhãn A", archived: false, industry: "FMCG", channels: ["SHOPEE", "TIKTOK_SHOP"], projectIds: ["p1", "p2", "p1", "lạ"] },
      { id: "b3", name: "Nhãn cũ", archived: true, industry: "FMCG", channels: [], projectIds: ["p1"] },
    ],
    projects: [
      P("p2", { approvedBudget: 50, contracts: [C("k2", { status: CANCELLED, valueExVat: 999 })], received: 10, outstanding: 5 }),
      P("p1", {
        approvedBudget: 100,
        contracts: [C("k1", { status: SIGNED, valueExVat: 1000, signedDate: "2026-10-01" }), C("a1", { kind: "ANNEX", valueExVat: 200 })],
        received: 700,
        outstanding: 620,
      }),
    ],
  });
}

test("Overview (CEO / Finance): đủ 6 số tổng, bảng Nhãn hàng bỏ nhãn lưu trữ, bảng Dự án có Status HĐ + đủ cột tiền (AC5, AC7)", () => {
  const o = sample(true);
  assert.equal(o.canSeeMoney, true);
  assert.deepEqual(o.totals, { contractValue: 1200, received: 710, outstanding: 625, budget: 150, brandCount: 2, projectCount: 2 });
  assert.deepEqual(
    o.brands.map((b) => [b.customerName, b.name, b.industry, b.channels, b.projects.map((p) => p.id)]),
    [
      ["Khách A", "Nhãn A", "FMCG", ["SHOPEE", "TIKTOK_SHOP"], ["p1", "p2"]],
      ["Khách A", "Nhãn Z", null, [], []],
    ],
  );
  assert.deepEqual(
    o.projects.map((p) => [p.id, p.contractStatus, p.contractValue, p.received, p.outstanding, p.budget]),
    [
      ["p1", SIGNED, 1200, 700, 620, 100],
      ["p2", CANCELLED, 0, 10, 5, 50],
    ],
  );
});

test("Overview (Manager / Staff): có Giá trị HĐ, KHÔNG có khoá Đã thu / Còn phải thu / Ngân sách ở số tổng, từng dự án và API (AC4)", () => {
  const o = sample(false);
  assert.equal(o.canSeeMoney, false);
  assert.deepEqual(o.totals, { contractValue: 1200, brandCount: 2, projectCount: 2 });
  for (const p of o.projects) for (const key of COLLECTED_MONEY_KEYS) assert.equal(key in p, false, `${p.id}.${key}`);
  const dto = customerOverviewDto(o);
  const json = JSON.stringify(dto);
  for (const key of COLLECTED_MONEY_KEYS) assert.equal(json.includes(`"${key}"`), false, key);
  assert.equal((dto.totals as Record<string, unknown>).contract_value, 1200);
  assert.equal((dto.projects as Record<string, unknown>[])[0].contract_status, SIGNED);
  assert.equal((dto.projects as Record<string, unknown>[])[0].contract_status_code, "SIGNED");
});

test("Overview API (CEO / Finance): snake_case đủ khoá; Ngân sách tổng = null khi không dự án nào có ngân sách", () => {
  const dto = customerOverviewDto(sample(true));
  assert.deepEqual(dto.totals, { contract_value: 1200, received: 710, outstanding: 625, budget: 150, brand_count: 2, project_count: 2 });
  assert.deepEqual(Object.keys((dto.projects as Record<string, unknown>[])[0]), [
    "id", "code", "name", "contract_status", "contract_status_code", "contract_value", "received", "outstanding", "budget",
  ]);
  assert.deepEqual(Object.keys((dto.brands as Record<string, unknown>[])[0]), ["id", "client_name", "name", "industry", "channels", "projects", "hidden_project_count"]);
  assert.equal(dto.hidden_projects, null);
  const empty = buildCustomerOverview({ customer: { id: "c", code: null, name: "K", spaceId: "s" }, canSeeMoney: true, brands: [], projects: [P("x")] });
  assert.equal(empty.totals.budget, null);
  assert.equal(empty.projects[0].contractStatus, null);
});

function sampleWithHidden(canSee: boolean) {
  return buildCustomerOverview({
    customer: { id: "c1", code: "CUS001", name: "Khách A", spaceId: "crm" },
    canSeeMoney: canSee,
    brands: [{ id: "b1", name: "Nhãn A", archived: false, industry: null, channels: [], projectIds: ["p1", "bí-mật-1", "bí-mật-2", "bí-mật-1"] }],
    projects: [
      P("p1", { approvedBudget: 100, contracts: [C("k1", { valueExVat: 1000, signedDate: "2026-10-01" })], received: 300, outstanding: 800 }),
      P("bí-mật-1", { code: "PRJ-RIENG", name: "Dự án riêng tư X", canOpen: false, approvedBudget: 40, contracts: [C("k2", { status: REVIEW, valueExVat: 500 })], received: 50, outstanding: 500 }),
      P("bí-mật-2", { code: "PRJ-KHAC", name: "Dự án space khác", canOpen: false, contracts: [C("k3", { valueExVat: 200 })], received: 0, outstanding: 220 }),
    ],
  });
}

test("Overview: dự án không mở được (Riêng tư / space khác) không lộ id, mã, tên, Status HĐ — gộp 1 dòng, số tổng vẫn đủ", () => {
  for (const canSee of [true, false]) {
    const o = sampleWithHidden(canSee);
    assert.deepEqual(o.projects.map((p) => p.id), ["p1"]);
    assert.deepEqual(o.brands[0].projects.map((p) => p.id), ["p1"]);
    assert.equal(o.brands[0].hiddenProjectCount, 2);
    assert.equal(o.totals.projectCount, 3);
    assert.equal(o.totals.contractValue, 1700);
    assert.equal(o.hiddenProjects?.count, 2);
    assert.equal(o.hiddenProjects?.contractValue, 700);
    // Tổng các dòng = số tổng.
    assert.equal(o.projects.reduce((s, p) => s + p.contractValue, 0) + (o.hiddenProjects?.contractValue ?? 0), o.totals.contractValue);
    for (const json of [JSON.stringify(o), JSON.stringify(customerOverviewDto(o))]) {
      for (const leak of ["bí-mật", "PRJ-RIENG", "PRJ-KHAC", "Dự án riêng tư X", "Dự án space khác", REVIEW]) {
        assert.equal(json.includes(leak), false, `${canSee}: ${leak}`);
      }
    }
  }
  const full = sampleWithHidden(true);
  assert.deepEqual(full.hiddenProjects, { count: 2, contractValue: 700, received: 50, outstanding: 720, budget: 40 });
  assert.deepEqual(full.totals, { contractValue: 1700, received: 350, outstanding: 1520, budget: 140, brandCount: 1, projectCount: 3 });
  assert.deepEqual(customerOverviewDto(full).hidden_projects, { count: 2, contract_value: 700, received: 50, outstanding: 720, budget: 40 });
  // Không quyền tiền: dòng gộp cũng bỏ khoá Đã thu / Còn phải thu / Ngân sách.
  const cut = sampleWithHidden(false);
  assert.deepEqual(cut.hiddenProjects, { count: 2, contractValue: 700 });
  assert.deepEqual(customerOverviewDto(cut).hidden_projects, { count: 2, contract_value: 700 });
});

test("Excel khách: Giá trị HĐ luôn có; Đã thu / Còn phải thu / Ngân sách chỉ khi có quyền (AC4)", () => {
  assert.deepEqual(exportMoneyColumns(false), ["contractValue"]);
  assert.deepEqual(exportMoneyColumns(true), ["contractValue", "received", "outstanding", "budget"]);
});
