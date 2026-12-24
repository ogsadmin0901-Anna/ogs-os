import { test } from "node:test";
import assert from "node:assert/strict";
import { CANCELLED_CONTRACT_STATUS } from "@/lib/crm/customer-overview-model";
import { acceptanceTags, buildClientsOverview, receivedPercent, RUNNING_CONTRACT_STATUS, type ClientsOverviewProjectInput } from "./clients-overview-model";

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
  assert.equal(o.totals.runningProjects, 2);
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
