import { test } from "node:test";
import assert from "node:assert/strict";
import { CLIENT_INFO_MSG, brandRunState, clientInfoPatch, isInfoEmpty } from "./clients-info-model";

// OGS-247 — tab Thông tin & Đầu mối: trạng thái nhãn tự tính (G4), form Sửa thông tin. (OGS-356 bỏ tự chọn khách đầu tiên — xem clients-screen-model.test.ts.)

test("G4: nhãn có dự án Đang thực hiện → Đang chạy; còn lại → Chuẩn bị", () => {
  assert.equal(brandRunState(["Đã ký HD", "Đang thực hiện"]), "running");
  assert.equal(brandRunState(["Đã ký HD", null]), "preparing");
  assert.equal(brandRunState([]), "preparing");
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
