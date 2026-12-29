import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CLIENT_IDEMPOTENCY_KEY_MAX,
  clientIdempotencyStoreKey,
  clientStudioDraftOf,
  clientStudioErrors,
  emptyClientStudioDraft,
  firstErrorField,
  isClientStudioDirty,
  newClientStudioKey,
  normalizeTags,
  normalizeTaxCode,
} from "./client-studio-model";

const draft = (patch: Partial<ReturnType<typeof emptyClientStudioDraft>> = {}) => ({ ...emptyClientStudioDraft(), ...patch });

test("AC8: chỉ bắt buộc Tên khách — trống thì báo dưới ô Tên", () => {
  assert.deepEqual(clientStudioErrors(draft()), { name: "nameRequired" });
  assert.deepEqual(clientStudioErrors(draft({ name: "   " })), { name: "nameRequired" });
  assert.deepEqual(clientStudioErrors(draft({ name: "Công ty ABC" })), {});
});

test("đầu mối: có Email / Điện thoại thì cần Họ tên; sai dạng báo đúng ô", () => {
  assert.deepEqual(clientStudioErrors(draft({ name: "A", contactEmail: "a@b.vn" })), { contactName: "contactNameRequired" });
  assert.deepEqual(clientStudioErrors(draft({ name: "A", contactName: "Lan", contactEmail: "sai", contactPhone: "12" })), {
    contactEmail: "emailInvalid",
    contactPhone: "phoneInvalid",
  });
  assert.deepEqual(clientStudioErrors(draft({ name: "A", contactName: "Lan", contactEmail: "lan@abc.vn", contactPhone: "0901 234 567" })), {});
});

test("website phải có http(s)://; nhãn quá 120 ký tự chỉ báo khi có quyền tạo nhãn", () => {
  assert.deepEqual(clientStudioErrors(draft({ name: "A", website: "abc.vn" })), { website: "websiteInvalid" });
  assert.deepEqual(clientStudioErrors(draft({ name: "A", website: "https://abc.vn" })), {});
  const long = draft({ name: "A", brandName: "x".repeat(121) });
  assert.deepEqual(clientStudioErrors(long), { brandName: "brandNameTooLong" });
  assert.deepEqual(clientStudioErrors(long, { canBrand: false }), {});
});

test("ô lỗi đầu tiên theo thứ tự form", () => {
  assert.equal(firstErrorField({ website: "websiteInvalid", name: "nameRequired" }), "name");
  assert.equal(firstErrorField({}), null);
});

test("dirty: PIC mặc định không tính, gõ chữ thì tính", () => {
  const initial = emptyClientStudioDraft("u1");
  assert.equal(isClientStudioDirty(initial, initial), false);
  assert.equal(isClientStudioDirty({ ...initial, name: "  " }, initial), false);
  assert.equal(isClientStudioDirty({ ...initial, notes: "x" }, initial), true);
  assert.equal(isClientStudioDirty({ ...initial, picId: "" }, initial), true);
});

test("dữ liệu máy khách gửi: chỉ nhận chuỗi, cắt khoảng trắng và độ dài", () => {
  const d = clientStudioDraftOf({ name: "  ABC  ", taxCode: 123, tags: "x".repeat(600), extra: "bỏ" });
  assert.equal(d.name, "ABC");
  assert.equal(d.taxCode, "");
  assert.equal(d.tags.length, 500);
  assert.equal("extra" in d, false);
  assert.deepEqual(clientStudioDraftOf(null), emptyClientStudioDraft());
});

test("tags gọn: bỏ ô trống, bỏ trùng", () => {
  assert.equal(normalizeTags("VIP,  enterprise , ,vip"), "VIP, enterprise");
  assert.equal(normalizeTags(""), "");
});

test("MST so trùng bỏ khoảng trắng / gạch, không phân biệt hoa thường", () => {
  assert.equal(normalizeTaxCode("0101 234-567"), "0101234567");
  assert.equal(normalizeTaxCode(" AB-12 "), "ab12");
});

test("AC7: khoá chống trùng lưu với tiền tố client:, sai dạng / quá dài bị từ chối", () => {
  assert.equal(clientIdempotencyStoreKey("abc-123"), "client:abc-123");
  assert.equal(clientIdempotencyStoreKey(undefined), null);
  assert.equal(clientIdempotencyStoreKey("  "), null);
  assert.equal(clientIdempotencyStoreKey("có dấu"), "invalid");
  assert.equal(clientIdempotencyStoreKey(42), "invalid");
  assert.equal(clientIdempotencyStoreKey("a".repeat(CLIENT_IDEMPOTENCY_KEY_MAX)), `client:${"a".repeat(CLIENT_IDEMPOTENCY_KEY_MAX)}`);
  assert.equal(clientIdempotencyStoreKey("a".repeat(CLIENT_IDEMPOTENCY_KEY_MAX + 1)), "invalid");
});

test("khoá form mới hợp lệ và khác nhau mỗi lần mở", () => {
  const a = newClientStudioKey();
  const b = newClientStudioKey();
  assert.notEqual(a, b);
  assert.notEqual(clientIdempotencyStoreKey(a), "invalid");
});
