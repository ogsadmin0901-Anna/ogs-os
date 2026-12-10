// node:test — chạy: node --import tsx --test src/lib/crm/customer-list-columns.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  availableCustomerColumns,
  customFieldColumnKey,
  customFieldIdOfColumn,
  customerColumnsChanged,
  customerColumnsStorageKey,
  formatCustomFieldCell,
  parseCustomerColumnPrefs,
  setCustomerColumnVisible,
  visibleCustomerColumns,
} from "@/lib/crm/customer-list-columns";

const FIELDS = [{ id: "f1", name: "Hạng khách" }, { id: "f2", name: "Ngày ký" }];
const keys = (cols: { key: string }[]) => cols.map((c) => c.key);

test("mặc định (OGS-57): Tên + mã, Ngành, PIC, Nguồn, Trạng thái, Deal mở, Việc tới hạn, Tương tác gần nhất; cột phụ và trường tuỳ chỉnh ẩn", () => {
  const all = availableCustomerColumns({ showSales: true, customFields: FIELDS });
  assert.deepEqual(keys(visibleCustomerColumns(all, {})), [
    "name", "industry", "owner", "source", "profileStatus", "openDeals", "dueTasks", "lastTouch",
  ]);
  assert.ok(!all.some((c) => (c.key as string) === "legacyCode"), "OGS-93: không còn cột Mã cũ trong menu Cột");
  // OGS-16: bỏ cột Vị trí (Bản đồ) và Loại liên hệ (B2B) — không còn trong menu Cột.
  assert.ok(!all.some((c) => c.key === "location" || c.key === "contactType"));
  assert.ok(all.some((c) => c.key === "cf:f1" && c.group === "custom" && !c.defaultVisible));
  assert.equal(customerColumnsChanged(all, {}), false);
});

test("không có quyền \"sales.view\": không có cột Deal mở, kể cả khi đã lưu hiện", () => {
  const all = availableCustomerColumns({ showSales: false, customFields: [] });
  assert.ok(!all.some((c) => c.key === "openDeals"));
  const prefs = { openDeals: true };
  assert.deepEqual(keys(visibleCustomerColumns(all, prefs)), [
    "name", "industry", "owner", "source", "profileStatus", "dueTasks", "lastTouch",
  ]);
  assert.equal(customerColumnsChanged(all, prefs), false, "lựa chọn cột không được thấy không tính là đã đổi");
});

test("tick Email → hiện; bỏ tick Tags → ẩn; về mặc định thì xoá khỏi lựa chọn", () => {
  const all = availableCustomerColumns({ showSales: true, customFields: FIELDS });
  let prefs = setCustomerColumnVisible(all, {}, "email", true);
  prefs = setCustomerColumnVisible(all, prefs, "industry", false);
  prefs = setCustomerColumnVisible(all, prefs, "cf:f2", true);
  assert.deepEqual(prefs, { email: true, industry: false, "cf:f2": true });
  const shown = keys(visibleCustomerColumns(all, prefs));
  assert.ok(shown.includes("email") && shown.includes("cf:f2") && !shown.includes("industry"));
  assert.equal(customerColumnsChanged(all, prefs), true);
  assert.deepEqual(setCustomerColumnVisible(all, prefs, "email", false), { industry: false, "cf:f2": true });
});

test("cột Khách hàng không ẩn được", () => {
  const all = availableCustomerColumns({ showSales: true, customFields: [] });
  assert.deepEqual(setCustomerColumnVisible(all, {}, "name", false), {});
  assert.ok(keys(visibleCustomerColumns(all, { name: false })).includes("name"));
  assert.deepEqual(setCustomerColumnVisible(all, {}, "khong-co", true), {}, "cột lạ bỏ qua");
});

test("đọc lựa chọn đã lưu: hỏng / sai kiểu → rỗng, giữ đúng giá trị boolean", () => {
  assert.deepEqual(parseCustomerColumnPrefs(null), {});
  assert.deepEqual(parseCustomerColumnPrefs("{hỏng"), {});
  assert.deepEqual(parseCustomerColumnPrefs("[1,2]"), {});
  assert.deepEqual(parseCustomerColumnPrefs('{"tags":false,"email":"yes","phone":true}'), { tags: false, phone: true });
});

test("khoá lưu tách theo space và người dùng; key trường tuỳ chỉnh", () => {
  assert.notEqual(customerColumnsStorageKey("s1", "u1"), customerColumnsStorageKey("s1", "u2"));
  assert.notEqual(customerColumnsStorageKey("s1", "u1"), customerColumnsStorageKey("s2", "u1"));
  assert.equal(customFieldIdOfColumn(customFieldColumnKey("abc")), "abc");
  assert.equal(customFieldIdOfColumn("email"), null);
});

test("formatCustomFieldCell theo loại trường", () => {
  assert.equal(formatCustomFieldCell("TEXT", "  "), "");
  assert.equal(formatCustomFieldCell("CHECKBOX", "true"), "Có");
  assert.equal(formatCustomFieldCell("CHECKBOX", "false"), "");
  assert.equal(formatCustomFieldCell("MULTI_SELECT", "A,B"), "A, B");
  assert.equal(formatCustomFieldCell("DATE", "2026-11-19"), "19/11/2026");
  assert.equal(formatCustomFieldCell("NUMBER", "1500000"), (1500000).toLocaleString("vi-VN"));
  assert.equal(formatCustomFieldCell("USER", "u1", (id) => (id === "u1" ? "An" : undefined)), "An");
  // Trường "Người dùng" của khách CRM là chữ nhập tay → không tra được tên thì giữ chữ gốc.
  assert.equal(formatCustomFieldCell("USER", "u9", () => undefined), "u9");
  assert.equal(formatCustomFieldCell("USER", "Anh Bình kho"), "Anh Bình kho");
});

test("EXC-2191: cột Stage chỉ khi dùng được Stage khách hàng; OGS-57: Stage, Nhóm khách, Product line mặc định ẩn", () => {
  const noStage = availableCustomerColumns({ showSales: true, customFields: [] });
  assert.ok(!noStage.some((c) => c.key === "stage"), "không phải thành viên space CRM → không có cột Stage, kể cả trong menu");
  assert.ok(!keys(visibleCustomerColumns(noStage, { stage: true })).includes("stage"));
  const all = availableCustomerColumns({ showSales: true, customFields: [], showStage: true });
  const shown = keys(visibleCustomerColumns(all, {}));
  assert.ok(all.some((c) => c.key === "stage"));
  assert.ok(!shown.includes("stage") && !shown.includes("customerGroup") && !shown.includes("productLines"));
  assert.ok(keys(visibleCustomerColumns(all, { stage: true })).includes("stage"));
});

test("EXC-2191 AC6: ẩn Stage + hiện Product line → lưu được, đọc lại vẫn giữ nguyên", () => {
  const all = availableCustomerColumns({ showSales: true, customFields: [], showStage: true });
  let prefs = setCustomerColumnVisible(all, {}, "stage", true);
  prefs = setCustomerColumnVisible(all, prefs, "productLines", true);
  assert.deepEqual(prefs, { stage: true, productLines: true });
  const reread = parseCustomerColumnPrefs(JSON.stringify(prefs));
  const shown = keys(visibleCustomerColumns(all, reread));
  assert.ok(shown.includes("productLines") && shown.includes("stage"));
  assert.equal(customerColumnsChanged(all, reread), true);
});
