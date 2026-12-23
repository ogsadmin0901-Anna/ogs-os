// node:test — chạy: node --import tsx --test src/lib/crm/customer-catalog-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CRM_LEAD_SOURCES_10_3,
  DEFAULT_INDUSTRIES,
  DEFAULT_PROFILE_STATUSES,
  catalogSelectOptions,
  defaultProfileStatusId,
  isDuplicateCatalogName,
  profileStatusLabelKey,
} from "@/lib/crm/customer-catalog-model";
import { DEFAULT_LEAD_SOURCES } from "@/lib/crm/lead-sources";

test("AC7: 7 trạng thái hồ sơ, 16 ngành, không trùng; nguồn lead mặc định có đủ 6 giá trị 10.3", () => {
  assert.equal(DEFAULT_PROFILE_STATUSES.length, 7);
  assert.equal(DEFAULT_INDUSTRIES.length, 16);
  assert.equal(new Set(DEFAULT_INDUSTRIES).size, 16);
  assert.deepEqual([...DEFAULT_PROFILE_STATUSES], ["Pitching", "Dealing contract", "Sign off", "Active", "Inactive/ Closed", "Pending", "Cancel"]);
  const names = DEFAULT_LEAD_SOURCES.map((s) => s.name as string);
  for (const n of CRM_LEAD_SOURCES_10_3) assert.ok(names.includes(n), n);
  assert.equal(new Set(names).size, names.length, "không nhân đôi Khác");
});

test("trạng thái mặc định khi tạo: Pitching đang dùng → mục đang dùng đầu tiên → null", () => {
  const list = [
    { id: "s0", name: "Dealing contract", active: true },
    { id: "s1", name: "pitching", active: true },
  ];
  assert.equal(defaultProfileStatusId(list), "s1");
  assert.equal(defaultProfileStatusId([{ ...list[1], active: false }, list[0]]), "s0");
  assert.equal(defaultProfileStatusId([]), null);
  // OGS-59: không bao giờ tự gán Active (phải qua luật chuyển Active).
  assert.equal(defaultProfileStatusId([{ id: "a", name: "Active", active: true }, list[0]]), "s0");
  assert.equal(defaultProfileStatusId([{ id: "a", name: "Active", active: true }]), null);
  // OGS-169: khách mới = Đang chào dịch vụ → không lấy mục ánh xạ sang trạng thái khác.
  assert.equal(defaultProfileStatusId([{ id: "c", name: "Cancel", active: true }, { id: "p", name: "Pending", active: true }]), null);
  assert.equal(defaultProfileStatusId([{ id: "c", name: "Cancel", active: true }, { id: "x", name: "Tự thêm", active: true }]), "x");
});

test("ô chọn danh mục: chỉ mục đang dùng + mục khách đang giữ (đã ẩn); có / không có ô bỏ chọn", () => {
  const items = [
    { id: "a", name: "Fashion", active: true },
    { id: "b", name: "Pet Care", active: false },
  ];
  assert.deepEqual(catalogSelectOptions(items, null, "Chưa chọn"), [{ value: "", label: "Chưa chọn" }, { value: "a", label: "Fashion" }]);
  assert.deepEqual(catalogSelectOptions(items, "b", null), [{ value: "a", label: "Fashion" }, { value: "b", label: "Pet Care (đã ẩn)" }]);
});

test("trùng tên trong danh mục: không phân biệt hoa thường / khoảng trắng; bỏ qua mục đang sửa", () => {
  const items = [{ id: "a", name: "Pet Care" }];
  assert.equal(isDuplicateCatalogName("  pet   care ", items), true);
  assert.equal(isDuplicateCatalogName("Pet Care", items, "a"), false);
  assert.equal(isDuplicateCatalogName("Fashion", items), false);
});

test("profileStatusLabelKey (OGS-113): 7 trạng thái chuẩn có khoá dịch, không phân biệt hoa thường / khoảng trắng; tên lạ → null", () => {
  const keys = DEFAULT_PROFILE_STATUSES.map((n) => profileStatusLabelKey(n));
  assert.deepEqual(keys, ["pitching", "dealingContract", "signOff", "active", "inactiveClosed", "pending", "cancel"]);
  assert.equal(profileStatusLabelKey("  pitching "), "pitching");
  assert.equal(profileStatusLabelKey("Inactive / Closed"), "inactiveClosed");
  assert.equal(profileStatusLabelKey("inactive/closed"), "inactiveClosed");
  assert.equal(profileStatusLabelKey("Khách VIP"), null);
  assert.equal(profileStatusLabelKey("New"), null);
});
