import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  BRAND_RELATED_KINDS,
  CEO_PURGE_BLOCK_KINDS,
  CEO_PURGE_KINDS,
  CLIENT_DELETE_MSG,
  CUSTOMER_RELATED_KINDS,
  brandBlockedMessage,
  bulkDeleteIds,
  ceoPurgePlan,
  clientDeleteAllowed,
  customerBlockedMessage,
  nameWithCode,
  relatedItems,
  purgeCountsJson,
  relatedTotal,
  type BrandRelatedKind,
  type CeoPurgeBlockKind,
  type CeoPurgeKind,
  type CustomerRelatedKind,
  type RelatedCounts,
} from "./client-delete-model";
import { DEFAULT_ROLE_GRANTS, EXPLICIT_ONLY_PERMISSIONS, V63_CLIENT_DELETE_GRANTS } from "@/lib/rbac/catalog";
import { hasPermission, mergePermissionKeys, type UserGrants } from "@/lib/rbac/permission-model";

// OGS-322 — Xoá Khách hàng / Nhãn hàng chỉ CEO V6.3: quyền, đếm dữ liệu liên quan, câu báo.

const zeros = <K extends string>(kinds: readonly K[]) => Object.fromEntries(kinds.map((k) => [k, 0])) as RelatedCounts<K>;
const grants = (keys: readonly string[], isAdmin = false, isSystem = false): UserGrants => ({
  isAdmin,
  isSystem,
  keys: mergePermissionKeys(keys as never[], []),
});

test("AC4/AC5: chỉ CEO V6.3 (vai CEO + khoá client.delete) xoá được; Admin, vai khác, bot / MCP thì không", () => {
  assert.equal(clientDeleteAllowed({ systemAccount: false, systemCeo: true, hasDeleteKey: true }), true);
  // Admin hệ thống / người phụ trách: không phải CEO V6.3 → chặn, kể cả được cấp tay khoá.
  assert.equal(clientDeleteAllowed({ systemAccount: false, systemCeo: false, hasDeleteKey: true }), false);
  // CEO V6.3 nhưng vai bị gỡ khoá → chặn.
  assert.equal(clientDeleteAllowed({ systemAccount: false, systemCeo: true, hasDeleteKey: false }), false);
  // Tài khoản hệ thống (bot) không bao giờ.
  assert.equal(clientDeleteAllowed({ systemAccount: true, systemCeo: true, hasDeleteKey: true }), false);
});

test("khoá client.delete: quyền chỉ gán, chỉ vai CEO V6.3 có mặc định; Admin không tự có", () => {
  assert.ok(EXPLICIT_ONLY_PERMISSIONS.has("client.delete"));
  assert.deepEqual(V63_CLIENT_DELETE_GRANTS, { v63_ceo: ["client.delete"] });
  assert.equal(hasPermission(grants(DEFAULT_ROLE_GRANTS.v63_ceo), "client.delete"), true);
  assert.equal(hasPermission(grants([], true), "client.delete"), false, "Admin không tự có");
  assert.equal(hasPermission(grants(["client.delete"], false, true), "client.delete"), false, "bot không bao giờ có");
  for (const [role, keys] of Object.entries(DEFAULT_ROLE_GRANTS)) {
    if (role !== "v63_ceo") assert.equal(keys.includes("client.delete"), false, role);
  }
});

test("file SQL cấp client.delete cho v63_ceo, chạy lại an toàn, không BEGIN / COMMIT", () => {
  const sql = readFileSync(join(process.cwd(), "prisma/sql/2026-12-27-ogs322-client-delete.sql"), "utf8");
  const code = sql.replace(/--[^\n]*/g, "");
  assert.match(code, /\('client\.delete', 'clients',/);
  assert.match(code, /\('v63_ceo', 'client\.delete'\)/);
  assert.equal((code.match(/ON CONFLICT DO NOTHING/g) ?? []).length, 2);
  assert.doesNotMatch(code, /\b(BEGIN|COMMIT|DROP)\b|DELETE\s+FROM|UPDATE\s+"/);
});

test("AC1: nhãn không có dữ liệu liên quan → tổng 0 (xoá được)", () => {
  const counts = zeros(BRAND_RELATED_KINDS);
  assert.equal(relatedTotal(BRAND_RELATED_KINDS, counts), 0);
  assert.deepEqual(relatedItems(BRAND_RELATED_KINDS, counts), []);
});

test("AC2: nhãn có việc / dự án → chặn, báo số lượng từng loại theo thứ tự + gợi ý Ẩn nhãn", () => {
  const counts: RelatedCounts<BrandRelatedKind> = { ...zeros(BRAND_RELATED_KINDS), projects: 1, workItems: 3 };
  assert.equal(relatedTotal(BRAND_RELATED_KINDS, counts), 4);
  const items = relatedItems(BRAND_RELATED_KINDS, counts);
  assert.deepEqual(items, [
    { kind: "workItems", count: 3 },
    { kind: "projects", count: 1 },
  ]);
  assert.equal(brandBlockedMessage(items), "Nhãn đang có 3 việc, 1 dự án — không xoá được. Hãy Ẩn nhãn");
});

test("AC3: khách có báo giá / phụ lục / hoá đơn → chặn, gợi ý đổi sang Ngừng", () => {
  const counts: RelatedCounts<CustomerRelatedKind> = { ...zeros(CUSTOMER_RELATED_KINDS), quotes: 2, annexes: 1, invoices: 4 };
  assert.ok(relatedTotal(CUSTOMER_RELATED_KINDS, counts) > 0);
  const msg = customerBlockedMessage(relatedItems(CUSTOMER_RELATED_KINDS, counts));
  assert.equal(msg, "Khách đang có 2 báo giá, 1 phụ lục, 4 hoá đơn — không xoá được. Hãy đổi trạng thái sang Ngừng");
});

test("đếm thiếu loại / số hỏng → coi như có dữ liệu (không xoá)", () => {
  const partial: Partial<RelatedCounts<CustomerRelatedKind>> = { ...zeros(CUSTOMER_RELATED_KINDS) };
  delete partial.invoices;
  assert.equal(relatedTotal(CUSTOMER_RELATED_KINDS, partial), Number.POSITIVE_INFINITY);
  assert.equal(relatedTotal(BRAND_RELATED_KINDS, { ...zeros(BRAND_RELATED_KINDS), quotes: Number.NaN }), Number.POSITIVE_INFINITY);
  assert.equal(relatedTotal(BRAND_RELATED_KINDS, { ...zeros(BRAND_RELATED_KINDS), quotes: -1 }), Number.POSITIVE_INFINITY);
});

test("danh sách loại phải đếm có đủ các loại spec mục 6 (khách: kể cả hoá đơn, khoản chi, working link, NMV, booking)", () => {
  for (const k of ["workItems", "projects", "quotes", "annexes", "budgetPlans", "salesTargets", "salesActuals", "brief"] as const) {
    assert.ok((BRAND_RELATED_KINDS as readonly string[]).includes(k), k);
  }
  for (const k of ["brands", "workItems", "projects", "contracts", "quotes", "annexes", "invoices", "expenses", "workingLinks", "salesTargets", "bookings"] as const) {
    assert.ok((CUSTOMER_RELATED_KINDS as readonly string[]).includes(k), k);
  }
});

test("tên + mã, danh sách id xoá nhiều", () => {
  assert.equal(nameWithCode("Adiva", "CUS006"), "Adiva · CUS006");
  assert.equal(nameWithCode("Adiva", null), "Adiva");
  assert.deepEqual(bulkDeleteIds(["a", "b", "a", 3, ""]), ["a", "b"]);
  assert.equal(bulkDeleteIds([]), null);
  assert.equal(bulkDeleteIds("a"), null);
  assert.equal(bulkDeleteIds(Array.from({ length: 501 }, (_, i) => `id${i}`)), null);
  assert.equal(CLIENT_DELETE_MSG.denied, "Chỉ CEO V6.3 xoá được Khách hàng / Nhãn hàng");
});

// ---------- OGS-444 — CEO xoá hẳn khách kèm dữ liệu phụ ----------

const purgeZeros = () => ({ purge: zeros(CEO_PURGE_KINDS), block: zeros(CEO_PURGE_BLOCK_KINDS), unlinkedTasks: 0 });

test("OGS-444: nhóm xoá kèm / nhóm chặn đúng spec mục 2 (đầu mối chặn, không loại nào nằm cả 2 nhóm)", () => {
  assert.deepEqual([...CEO_PURGE_KINDS], ["brands", "brief", "drafts", "changeLogs", "workingLinks", "comments", "activities"]);
  for (const k of ["contracts", "invoices", "payments", "expenses", "quotes", "annexes", "projects", "workItems", "bookings", "contacts"] as const) {
    assert.ok((CEO_PURGE_BLOCK_KINDS as readonly string[]).includes(k), k);
  }
  for (const k of CEO_PURGE_KINDS) assert.equal((CEO_PURGE_BLOCK_KINDS as readonly string[]).includes(k), false, k);
});

test("OGS-444 AC1: chỉ có dữ liệu xoá kèm (Abc: 1 nhãn, brief, lịch sử…) → xoá được, liệt kê từng loại + số lượng", () => {
  const counts = purgeZeros();
  counts.purge.brands = 1;
  counts.purge.changeLogs = 2;
  counts.purge.brief = 1;
  counts.unlinkedTasks = 1;
  const plan = ceoPurgePlan(counts);
  assert.equal(plan.canDelete, true);
  assert.equal(plan.message, null);
  assert.deepEqual(plan.blocked, []);
  assert.deepEqual(plan.purge, [
    { kind: "brands", count: 1 },
    { kind: "brief", count: 1 },
    { kind: "changeLogs", count: 2 },
  ]);
  assert.equal(plan.unlinkedTasks, 1);
  assert.deepEqual(purgeCountsJson(plan.purge), { brands: 1, brief: 1, changeLogs: 2 });
  // Khách trống hoàn toàn cũng xoá được.
  assert.equal(ceoPurgePlan(purgeZeros()).canDelete, true);
});

test("OGS-444 AC5: còn hợp đồng / hoá đơn / lần thu → chặn, nói rõ từng loại + số lượng", () => {
  const counts = purgeZeros();
  counts.purge.brands = 1;
  counts.block.contracts = 1;
  counts.block.invoices = 2;
  counts.block.payments = 3;
  const plan = ceoPurgePlan(counts);
  assert.equal(plan.canDelete, false);
  assert.deepEqual(plan.blocked, [
    { kind: "contracts", count: 1 },
    { kind: "invoices", count: 2 },
    { kind: "payments", count: 3 },
  ]);
  assert.equal(plan.message, "Khách đang có 1 hợp đồng, 2 hoá đơn, 3 lần thu — dữ liệu thật, không xoá kèm được. Xử lý các mục này trước");
  // Đầu mối / việc cũng chặn (Giả định spec mục 12).
  const c2 = purgeZeros();
  c2.block.contacts = 1;
  assert.equal(ceoPurgePlan(c2).canDelete, false);
});

test("OGS-444: số đếm thiếu / hỏng ở bất kỳ nhóm nào → chặn (không xoá mù)", () => {
  const missing = purgeZeros() as { purge: Partial<RelatedCounts<CeoPurgeKind>>; block: Partial<RelatedCounts<CeoPurgeBlockKind>>; unlinkedTasks: number };
  delete missing.block.invoices;
  assert.equal(ceoPurgePlan(missing).canDelete, false);
  assert.match(ceoPurgePlan(missing).message ?? "", /dữ liệu chưa đọc được/);
  const bad = purgeZeros();
  bad.purge.comments = Number.NaN;
  assert.equal(ceoPurgePlan(bad).canDelete, false);
  const badTasks = purgeZeros();
  badTasks.unlinkedTasks = -1;
  assert.equal(ceoPurgePlan(badTasks).canDelete, false);
});
