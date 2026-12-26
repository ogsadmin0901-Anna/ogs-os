import { test } from "node:test";
import assert from "node:assert/strict";
import { CANCELLED_CONTRACT_STATUS } from "@/lib/crm/customer-overview-model";
import { acceptanceTags, buildClientsOverview, isOverviewRunningProject, receivedPercent, RUNNING_CONTRACT_STATUS, type ClientsOverviewProjectInput } from "./clients-overview-model";

// OGS-247 — tab Tổng quan: thẻ số, bảng Nhãn hàng / Dự án, cắt Đã thu / Còn phải thu theo quyền (máy chủ), dự án ngoài phạm vi gộp 1 dòng.

const contract = (id: string, valueExVat: number, status = RUNNING_CONTRACT_STATUS) => ({ id, kind: "CONTRACT", status, valueExVat, signedDate: "2026-01-01", createdAt: "2026-01-01T00:00:00Z" });

const project = (over: Partial<ClientsOverviewProjectInput> & { id: string }): ClientsOverviewProjectInput => ({
  spaceId: "sp",
  code: null,
  name: over.id,
  customerId: "c1",
  brandName: null,
  services: [],
  startDate: null,
  contractStatus: null,
  canOpen: true,
  contracts: [],
  received: 0,
  outstanding: 0,
  acceptance: [],
  ...over,
});

const input = (canSeeMoney: boolean) => ({
  customers: [
    { id: "c1", name: "Khách A" },
    { id: "c2", name: "Khách B" },
  ],
  brands: [
    { id: "b2", customerId: "c2", name: "Nhãn Z", industry: null, channels: [], projectIds: [] },
    { id: "b1", customerId: "c1", name: "Nhãn A", industry: "Mỹ phẩm", channels: ["SHOPEE"], projectIds: ["p1", "p3"] },
    { id: "bx", customerId: "cx", name: "Ngoài phạm vi", industry: null, channels: [], projectIds: [] },
  ],
  projects: [
    project({
      id: "p2",
      code: "PRJ002",
      customerId: "c2",
      contracts: [contract("k2", 50_000_000), contract("k2b", 10_000_000, CANCELLED_CONTRACT_STATUS)],
      contractStatus: "Tạm dừng",
      received: 0,
      outstanding: 20_000_000,
    }),
    project({
      id: "p1",
      code: "PRJ001",
      brandName: "Nhãn A",
      startDate: "2026-12-01",
      contracts: [contract("k1", 100_000_000)],
      contractStatus: RUNNING_CONTRACT_STATUS,
      received: 30_000_000,
      outstanding: 10_000_000,
      acceptance: [{ state: "signed", year: 2026, month: 10 }],
    }),
    project({ id: "p3", code: "PRJ003", canOpen: false, contracts: [contract("k3", 50_000_000)], contractStatus: RUNNING_CONTRACT_STATUS, received: 20_000_000 }),
  ],
  canSeeMoney,
  today: "2026-12-24",
});

test("có quyền tiền: tổng gồm cả dự án ẩn, bỏ HĐ Hủy, đếm dự án đang chạy, tỉ lệ đã thu", () => {
  const o = buildClientsOverview(input(true));
  assert.equal(o.totals.contractValue, 200_000_000);
  assert.equal(o.totals.received, 50_000_000);
  assert.equal(o.totals.outstanding, 30_000_000);
  // OGS-287: đang chạy = chưa kết thúc → cả 3 dự án (p2 "Tạm dừng" cũng tính), khớp 2 dòng bảng + 1 dự án ẩn.
  assert.equal(o.totals.runningProjects, 3);
  assert.equal(receivedPercent(o.totals.receivedRatio), 25);
  assert.deepEqual(
    o.projects.map((p) => p.code),
    ["PRJ001", "PRJ002"],
  );
  const p1 = o.projects[0];
  assert.equal(p1.customerName, "Khách A");
  assert.equal(p1.daysRunning, 24);
  assert.equal(p1.received, 30_000_000);
  assert.deepEqual(o.hiddenProjects, { count: 1, contractValue: 50_000_000, received: 20_000_000, outstanding: 0 });
});

test("không quyền tiền: không có khoá Đã thu / Còn phải thu / tỉ lệ ở tổng, từng dự án và dòng gộp", () => {
  const o = buildClientsOverview(input(false));
  assert.equal(o.canSeeMoney, false);
  for (const row of [o.totals, ...o.projects, o.hiddenProjects ?? {}]) {
    assert.equal("received" in row, false);
    assert.equal("outstanding" in row, false);
    assert.equal("receivedRatio" in row, false);
  }
  assert.equal(o.totals.contractValue, 200_000_000);
  assert.equal(JSON.stringify(o).includes("30000000"), false);
});

test("bảng nhãn: chỉ khách trong phạm vi, xếp theo khách rồi nhãn, dự án ẩn chỉ đếm", () => {
  const o = buildClientsOverview(input(true));
  assert.deepEqual(
    o.brands.map((b) => b.id),
    ["b1", "b2"],
  );
  assert.deepEqual(
    o.brands[0].projects.map((p) => p.code),
    ["PRJ001"],
  );
  assert.equal(o.brands[0].hiddenProjectCount, 1);
  assert.deepEqual(o.brands[1].projects, []);
});

test("không có dự án: tổng 0, tỉ lệ null, không dòng gộp", () => {
  const o = buildClientsOverview({ ...input(true), projects: [] });
  assert.equal(o.totals.contractValue, 0);
  assert.equal(o.totals.receivedRatio, null);
  assert.equal(receivedPercent(o.totals.receivedRatio), null);
  assert.equal(o.hiddenProjects, null);
});

test("biên bản nghiệm thu: chưa có mốc → Chưa đến kỳ", () => {
  assert.deepEqual(acceptanceTags([]), [{ kind: "notYet" }]);
  assert.deepEqual(acceptanceTags([{ state: "pending", year: 2026, month: 11 }]), [{ kind: "pending", month: 11, year: 2026 }]);
});

// OGS-287 — "Dự án đang chạy" khớp khối Dự án; tổng tiền cộng trên đúng các dự án đang hiện.

test("đang chạy = chưa kết thúc: trống tính, Hủy / Đã thanh lý / Đã kết thúc không", () => {
  assert.equal(isOverviewRunningProject(null), true);
  assert.equal(isOverviewRunningProject(""), true);
  assert.equal(isOverviewRunningProject(RUNNING_CONTRACT_STATUS), true);
  assert.equal(isOverviewRunningProject("Đang nghiệm thu"), true);
  assert.equal(isOverviewRunningProject("Đã ký"), true);
  assert.equal(isOverviewRunningProject(CANCELLED_CONTRACT_STATUS), false);
  assert.equal(isOverviewRunningProject("Đã thanh lý"), false);
  assert.equal(isOverviewRunningProject("Đã kết thúc"), false);
});

test("dự án chưa có HĐ được đếm và liệt kê (PRJ018, PRJ022) — tổng 0 ₫ vẫn là số 0", () => {
  const o = buildClientsOverview({
    ...input(true),
    brands: [],
    projects: [project({ id: "a", code: "PRJ022", customerId: "c2" }), project({ id: "b", code: "PRJ018" })],
  });
  assert.equal(o.totals.runningProjects, 2);
  assert.deepEqual(
    o.projects.map((p) => p.code),
    ["PRJ018", "PRJ022"],
  );
  assert.equal(o.totals.contractValue, 0);
  assert.equal(o.hiddenProjects, null);
});

test("HĐ Hủy / Thanh lý / Đã kết thúc: không đếm, không liệt kê, không cộng tiền; nhãn hàng vẫn giữ dự án", () => {
  const o = buildClientsOverview({
    ...input(true),
    projects: [
      project({ id: "p1", code: "PRJ001", contracts: [contract("k1", 100_000_000)], contractStatus: RUNNING_CONTRACT_STATUS, received: 10_000_000 }),
      project({ id: "p3", code: "PRJ003", contracts: [contract("k3", 70_000_000, CANCELLED_CONTRACT_STATUS)], contractStatus: CANCELLED_CONTRACT_STATUS }),
      project({ id: "p4", code: "PRJ004", contracts: [contract("k4", 40_000_000, "Đã thanh lý")], contractStatus: "Đã thanh lý", received: 40_000_000 }),
      project({ id: "p5", code: "PRJ005", canOpen: false, contracts: [contract("k5", 30_000_000)], contractStatus: "Đã kết thúc" }),
    ],
  });
  assert.equal(o.totals.runningProjects, 1);
  assert.deepEqual(
    o.projects.map((p) => p.code),
    ["PRJ001"],
  );
  assert.equal(o.hiddenProjects, null);
  assert.equal(o.totals.contractValue, 100_000_000);
  assert.equal(o.totals.received, 10_000_000);
  // Ô Giá trị HĐ = tổng các dòng (không còn dòng gộp dự án ẩn).
  assert.equal(o.totals.contractValue, o.projects.reduce((s, p) => s + p.contractValue, 0));
  assert.deepEqual(
    o.brands.find((b) => b.id === "b1")?.projects.map((p) => p.code),
    ["PRJ001", "PRJ003"],
  );
});

test("ô số = số dòng bảng + dự án ẩn; Giá trị HĐ = tổng dòng + dòng gộp", () => {
  const o = buildClientsOverview(input(true));
  assert.equal(o.totals.runningProjects, o.projects.length + (o.hiddenProjects?.count ?? 0));
  assert.equal(o.totals.contractValue, o.projects.reduce((s, p) => s + p.contractValue, 0) + (o.hiddenProjects?.contractValue ?? 0));
});
