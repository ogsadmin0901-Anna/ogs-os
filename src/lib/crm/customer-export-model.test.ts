import { test } from "node:test";
import assert from "node:assert/strict";
import { CUSTOMER_COLUMNS, parseCustomerImport } from "@/lib/crm/customer-excel";
import {
  DEFAULT_EXPORT_STATUSES,
  customFieldExportKey,
  defaultExportColumnKeys,
  exportColumnCatalog,
  needsListStats,
  pickExportColumns,
  toggleIn,
} from "@/lib/crm/customer-export-model";

const catalog = exportColumnCatalog({ customFields: [{ id: "f1", name: "Hạng" }], moneyColumns: ["contractValue"] });

test("danh mục cột xuất: cột bảng Danh sách đứng đầu, rồi cột liên hệ, trường tuỳ chỉnh, Ngày tạo, Số deal mở, tiền", () => {
  assert.deepEqual(
    catalog.map((c) => c.key),
    ["code", "name", "status", "owner", "industry", "brands", "projects", "phone", "email", "company", "address", "province", "source", "tags", "notes", "cf:f1", "createdAt", "openDeals", "contractValue"],
  );
  assert.equal(catalog.find((c) => c.key === "status")?.header, "Trạng thái");
  assert.equal(catalog.find((c) => c.key === "projects")?.header, "Số dự án đang chạy");
  assert.equal(catalog.find((c) => c.key === customFieldExportKey("f1"))?.header, "Hạng");
  assert.equal(new Set(catalog.map((c) => c.key)).size, catalog.length, "không trùng khoá");
});

test("xuất không kèm danh sách cột (trang khách cũ) → bố cục file cũ, không có cột mới", () => {
  assert.deepEqual(
    pickExportColumns(catalog, null).map((c) => c.header),
    [...CUSTOMER_COLUMNS.map((c) => c.header), "Hạng", "Ngày tạo", "Số deal mở", "Giá trị HĐ"],
  );
});

test("xuất theo cột đã tick: đúng thứ tự danh mục, bỏ khoá lạ / cột tiền không có quyền", () => {
  const picked = pickExportColumns(catalog, ["projects", "name", "received", "lạ", "code"]);
  assert.deepEqual(picked.map((c) => c.key), ["code", "name", "projects"]);
  assert.deepEqual(pickExportColumns(catalog, []), []);
});

test("cột tick sẵn = cột bảng đang hiện theo bề rộng màn", () => {
  assert.deepEqual(defaultExportColumnKeys(390), ["code", "name", "status", "owner"]);
  assert.deepEqual(defaultExportColumnKeys(1024), ["code", "name", "status", "owner", "brands", "projects"]);
  assert.deepEqual(defaultExportColumnKeys(1440), ["code", "name", "status", "owner", "industry", "brands", "projects"]);
  for (const w of [390, 768, 1280]) for (const k of defaultExportColumnKeys(w)) assert.ok(catalog.some((c) => c.key === k), k);
});

test("trạng thái tick sẵn: bỏ Ngưng hoạt động / Đã hủy (OGS-356: Đang đàm phán HĐ tính là đang theo dõi)", () => {
  assert.deepEqual([...DEFAULT_EXPORT_STATUSES], ["PITCHING", "NEGOTIATING", "ACTIVE", "PAUSED"]);
});

test("chỉ đọc thêm Ngành / Số nhãn / Dự án khi có tick cột đó", () => {
  assert.equal(needsListStats(pickExportColumns(catalog, ["code", "name", "status"])), false);
  assert.equal(needsListStats(pickExportColumns(catalog, ["brands"])), true);
});

test("bật / tắt lựa chọn giữ thứ tự gốc", () => {
  const all = ["a", "b", "c"];
  assert.deepEqual(toggleIn(all, ["c"], "a", true), ["a", "c"]);
  assert.deepEqual(toggleIn(all, ["a", "c"], "a", false), ["c"]);
});

test("file xuất có cột mới nhập lại được: các cột Trạng thái / Ngành / Số nhãn / Số dự án bị bỏ qua lặng lẽ", () => {
  const headers = pickExportColumns(catalog, catalog.map((c) => c.key)).map((c) => c.header);
  const parsed = parseCustomerImport([headers, headers.map((h) => (h === "Tên khách hàng" ? "Khách A" : ""))], { sources: [], members: [], customFields: [{ id: "f1", name: "Hạng", type: "TEXT", options: null, required: false }], existing: [] });
  assert.equal(parsed.fileError, null);
  assert.deepEqual(parsed.ignoredHeaders, []);
});
