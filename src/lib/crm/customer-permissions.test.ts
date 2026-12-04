// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/lib/crm/customer-permissions.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CUSTOMER_DELETE_OTHERS_DENIED,
  CUSTOMER_EDIT_OTHERS_DENIED,
  customerCan,
  customerDeniedMessage,
  defaultCustomerOwner,
  isOwnerChange,
} from "@/lib/crm/customer-permissions";
import { withImpliedPermissions, type SpacePermission } from "@/lib/space-permissions";

const ME = "u-me";
const OTHER = "u-other";
const hasOf = (keys: SpacePermission[]) => {
  const set = new Set(withImpliedPermissions(keys));
  return (key: SpacePermission) => set.has(key);
};
const MEMBER = hasOf(["space.view", "customer.create", "customer.edit_own", "customer.delete_own"]);
const MANAGER = hasOf(["space.view", "customer.create", "customer.edit", "customer.delete"]);
const VIEWER = hasOf(["space.view"]);

test("Thành viên: sửa / xoá khách mình phụ trách, không với khách người khác / chưa có người phụ trách; không đổi người phụ trách", () => {
  assert.deepEqual(customerCan(MEMBER, ME, ME), { edit: true, delete: true, reassign: false });
  assert.deepEqual(customerCan(MEMBER, ME, OTHER), { edit: false, delete: false, reassign: false });
  assert.deepEqual(customerCan(MEMBER, ME, null), { edit: false, delete: false, reassign: false });
});

test("Quản lý (quyền của người khác) có luôn quyền của mình: sửa / xoá / đổi người phụ trách mọi khách", () => {
  for (const owner of [ME, OTHER, null]) assert.deepEqual(customerCan(MANAGER, ME, owner), { edit: true, delete: true, reassign: true });
});

test("Câu báo: có quyền của mình → 'chỉ khách mình phụ trách'; không có → câu thiếu quyền của space", () => {
  assert.equal(customerDeniedMessage(MEMBER, "edit"), CUSTOMER_EDIT_OTHERS_DENIED);
  assert.equal(customerDeniedMessage(MEMBER, "delete"), CUSTOMER_DELETE_OTHERS_DENIED);
  assert.equal(customerDeniedMessage(VIEWER, "edit"), "Bạn không có quyền sửa khách hàng trong space này");
  assert.equal(customerDeniedMessage(VIEWER, "delete"), "Bạn không có quyền xoá khách hàng trong space này");
});

test("Đổi người phụ trách: không gửi / giữ nguyên = không đổi; '' và null = bỏ trống", () => {
  assert.equal(isOwnerChange(ME, undefined), false);
  assert.equal(isOwnerChange(ME, ME), false);
  assert.equal(isOwnerChange(null, ""), false);
  assert.equal(isOwnerChange(null, null), false);
  assert.equal(isOwnerChange(ME, OTHER), true);
  assert.equal(isOwnerChange(ME, null), true);
  assert.equal(isOwnerChange(null, ME), true);
});

test("Tạo khách: không chọn người phụ trách → Thành viên tự phụ trách, Quản lý để trống; đã chọn thì giữ", () => {
  assert.equal(defaultCustomerOwner(MEMBER, ME, undefined), ME);
  assert.equal(defaultCustomerOwner(MEMBER, ME, null), ME);
  assert.equal(defaultCustomerOwner(MEMBER, ME, OTHER), OTHER);
  assert.equal(defaultCustomerOwner(MANAGER, ME, undefined), null);
  assert.equal(defaultCustomerOwner(MANAGER, ME, OTHER), OTHER);
});
