import { test } from "node:test";
import assert from "node:assert/strict";
import { CLIENT_INFO_MSG, brandRunState, clientInfoPatch, isInfoEmpty, pickInfoCustomer } from "./clients-info-model";

// OGS-247 — tab Thông tin & Đầu mối: chọn khách (không có Tất cả), trạng thái nhãn tự tính (G4), form Sửa thông tin.

test("G4: nhãn có dự án Đang thực hiện → Đang chạy; còn lại → Chuẩn bị", () => {
  assert.equal(brandRunState(["Đã ký HD", "Đang thực hiện"]), "running");
  assert.equal(brandRunState(["Đã ký HD", null]), "preparing");
  assert.equal(brandRunState([]), "preparing");
});

test("ô chọn khách: Tất cả → khách đầu tiên; khách ngoài phạm vi → Không có quyền; không có khách → null", () => {
  const rows = [{ id: "c1" }, { id: "c2" }];
  assert.equal(pickInfoCustomer(rows, null), "c1");
  assert.equal(pickInfoCustomer(rows, "c2"), "c2");
  assert.equal(pickInfoCustomer(rows, "c9"), "forbidden");
  assert.equal(pickInfoCustomer([], null), null);
});

test("khách chưa có thông tin chi tiết", () => {
  const empty = { legalEntity: null, taxCode: null, address: null, billingEmail: null, paymentTerm: null, brands: [], contacts: [] };
  assert.equal(isInfoEmpty(empty), true);
  assert.equal(isInfoEmpty({ ...empty, paymentTerm: 0 }), false);
});

test("form Sửa thông tin: thiếu Tên khách → báo; Mã số thuế / Địa chỉ chỉ gửi khi có quyền hóa đơn; PIC trống giữ PIC cũ", () => {
  assert.deepEqual(clientInfoPatch({ name: "  " }, true), { error: CLIENT_INFO_MSG.nameRequired });
  assert.deepEqual(clientInfoPatch({ name: "A", paymentTerm: "9" }, true), { error: CLIENT_INFO_MSG.invalidPaymentTerm });
  const full = clientInfoPatch(
    { name: " Khách A ", legalEntity: "Cty A", taxCode: "0101", address: "HN", billingEmail: "kt@a.vn", paymentTerm: "30", picId: "u1", code: "CUS999" },
    true,
  );
  assert.deepEqual(full, {
    patch: { name: "Khách A", legalEntity: "Cty A", billingEmail: "kt@a.vn", paymentTerm: 30, taxCode: "0101", billingAddress: "HN", ownerId: "u1" },
  });
  const noBilling = clientInfoPatch({ name: "A", taxCode: "0101", address: "HN", paymentTerm: "", picId: "" }, false);
  assert.deepEqual(noBilling, { patch: { name: "A", legalEntity: null, billingEmail: null, paymentTerm: null } });
  // Dữ liệu lạ từ máy khách không làm sập.
  assert.deepEqual(clientInfoPatch(null, true), { error: CLIENT_INFO_MSG.nameRequired });
  assert.deepEqual(clientInfoPatch({ name: 5 }, true), { error: CLIENT_INFO_MSG.nameRequired });
});
