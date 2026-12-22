// node:test — chạy: node --import tsx --test src/lib/ceo/ceo-clients-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { customerListCodec } from "@/lib/crm/customer-list-query";
import {
  buildClientOverview,
  clientStatusHref,
  firstSpaceId,
  mapProjectCustomers,
  revenuePeriod,
  type ClientFact,
  type LegacyStatusItem,
  type RevenueInvoiceFact,
} from "@/lib/ceo/ceo-clients-model";

const TODAY = "2026-12-22";
const SPACES = [
  { id: "s2", createdAt: 2000 },
  { id: "s1", createdAt: 1000 },
];
const CATALOG: LegacyStatusItem[] = [
  { id: "st-pitch", spaceId: "s1", name: "Pitching" },
  { id: "st-deal", spaceId: "s1", name: "Dealing contract" },
  { id: "st-active", spaceId: "s1", name: "Active" },
  { id: "st-sign", spaceId: "s1", name: "Sign off" },
  { id: "st-pending", spaceId: "s1", name: "Pending" },
  { id: "st-cancel", spaceId: "s1", name: "Cancel" },
  { id: "x-active", spaceId: "s2", name: "Active" },
];
const client = (id: string, status: string, spaceId = "s1"): ClientFact => ({ id, spaceId, status });
const inv = (p: Partial<RevenueInvoiceFact> = {}): RevenueInvoiceFact => ({
  id: "i1",
  amountExVat: 100,
  issueYmd: "2026-06-01",
  revenueType: "REVENUE",
  projectId: "p1",
  ...p,
});

const build = (customers: ClientFact[], invoices: RevenueInvoiceFact[] = [], canViewMoney = true) =>
  buildClientOverview({
    customers,
    invoices,
    projectCustomer: new Map([
      ["p1", "k1"],
      ["p2", "k2"],
      ["p3", "k-out"],
    ]),
    catalog: CATALOG,
    spaces: SPACES,
    today: TODAY,
    canViewMoney,
  });

test("kỳ doanh thu: 01/01 năm hiện tại → hôm nay", () => {
  assert.deepEqual(revenuePeriod(TODAY), { from: "2026-01-01", to: TODAY });
});

test("AC4: 5 trạng thái OGS-169 đủ dòng (kể cả 0); tổng các dòng = tổng khách; doanh thu các dòng = Tổng cộng", () => {
  const o = build(
    [client("k1", "ACTIVE"), client("k2", "PITCHING"), client("k3", "ACTIVE"), client("k4", "CANCELLED"), client("k1", "ACTIVE")],
    [
      inv(),
      inv({ id: "i2", projectId: "p2", amountExVat: 300 }),
      inv({ id: "i3", amountExVat: 50, revenueType: "DEPOSIT" }), // không phải Doanh thu
      inv({ id: "i4", amountExVat: 70, issueYmd: "2025-12-31" }), // năm trước
      inv({ id: "i5", amountExVat: 80, issueYmd: "2026-12-23" }), // sau hôm nay
      inv({ id: "i6", amountExVat: 90, issueYmd: null }),
      inv({ id: "i7", amountExVat: 11, projectId: null }), // không gắn dự án
      inv({ id: "i8", amountExVat: 12, projectId: "p9" }), // dự án không gắn khách
      inv({ id: "i9", amountExVat: 13, projectId: "p3" }), // khách ngoài phạm vi xem
    ],
  );
  assert.deepEqual(o.rows.map((r) => r.key), ["PITCHING", "ACTIVE", "PAUSED", "INACTIVE", "CANCELLED"]);
  assert.deepEqual(o.rows.map((r) => r.count), [1, 2, 0, 0, 1]);
  assert.equal(o.total.count, 4, "khách trùng chỉ đếm 1 lần");
  assert.equal(o.rows.reduce((s, r) => s + r.count, 0), o.total.count);
  assert.deepEqual(o.rows.map((r) => r.revenue), [300, 100, 0, 0, 0]);
  assert.equal(o.total.revenue, 400);
  assert.equal(o.rows.reduce((s, r) => s + (r.revenue ?? 0), 0), o.total.revenue);
  assert.equal(o.rows[1].countRatio, 0.5);
  assert.equal(o.rows[0].revenueRatio, 0.75);
});

test("khách có trạng thái ngoài 5 giá trị → dòng Chưa có trạng thái (chỉ khi n > 0), không có link", () => {
  const o = build([client("k1", "ACTIVE"), client("k2", "LEGACY")]);
  assert.equal(o.rows.at(-1)?.key, "none");
  assert.equal(o.rows.at(-1)?.count, 1);
  assert.equal(o.rows.at(-1)?.href, null);
  assert.equal(build([client("k1", "ACTIVE")]).rows.some((r) => r.key === "none"), false);
});

test("tổng doanh thu 0 → % doanh thu '—' (null), không chia cho 0; 0 khách → bảng trống, % null", () => {
  const o = build([client("k1", "ACTIVE")]);
  assert.equal(o.total.revenue, 0);
  assert.ok(o.rows.every((r) => r.revenueRatio === null));
  const empty = build([]);
  assert.equal(empty.total.count, 0);
  assert.ok(empty.rows.every((r) => r.count === 0 && r.countRatio === null));
});

test("không có finance.view → không có số tiền nào (doanh thu null)", () => {
  const o = build([client("k1", "ACTIVE")], [inv()], false);
  assert.equal(o.total.revenue, null);
  assert.ok(o.rows.every((r) => r.revenue === null && r.revenueRatio === null));
});

test("AC5: link trạng thái → danh sách khách của space tạo sớm nhất, tick mọi mục cũ ánh xạ sang trạng thái đó", () => {
  assert.equal(firstSpaceId(SPACES), "s1");
  const o = build([client("k1", "ACTIVE")]);
  const href = (key: string) => o.rows.find((r) => r.key === key)?.href ?? null;
  assert.equal(href("ACTIVE"), "/spaces/s1/customers?st=st-active,st-sign");
  assert.equal(href("PITCHING"), "/spaces/s1/customers?st=st-pitch,st-deal,none", "hồ sơ chưa có trạng thái cũ = Đang chào dịch vụ");
  assert.equal(href("PAUSED"), "/spaces/s1/customers?st=st-pending");
  assert.equal(href("INACTIVE"), null, "space không có mục cũ nào → không link");
  // Ô lọc của danh sách đọc lại đúng các mục đó.
  const codec = customerListCodec({ showSales: false, picIds: new Set(), sourceIds: new Set(), statusIds: new Set(CATALOG.map((c) => c.id)) });
  assert.deepEqual(codec.parse(new URLSearchParams("st=st-active,st-sign")).status, ["st-active", "st-sign"]);
  assert.equal(clientStatusHref("CANCELLED", "s2", CATALOG), null);
});

test("dự án → khách: bảng nối (gắn sớm nhất trước), thiếu thì khách của phụ lục V6.3; 1 hóa đơn không cộng 2 lần", () => {
  const m = mapProjectCustomers(
    [
      { projectId: "p1", customerId: "kB", createdAt: 20 },
      { projectId: "p1", customerId: "kA", createdAt: 10 },
      { projectId: "p2", customerId: "kC", createdAt: 5 },
    ],
    [
      { projectId: "p2", customerId: "kX" },
      { projectId: "p3", customerId: "kY" },
    ],
  );
  assert.deepEqual([...m.entries()].sort(), [
    ["p1", "kA"],
    ["p2", "kC"],
    ["p3", "kY"],
  ]);
});
