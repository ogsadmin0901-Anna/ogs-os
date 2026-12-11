import { test } from "node:test";
import assert from "node:assert/strict";
import {
  activeBlockedMessage,
  contactFieldErrors,
  contactInputSchema,
  customerInfoSchema,
  isActiveBlockedMessage,
  isValidWebsite,
  missingCodesForActive,
  missingCodesFromActiveBlockedMessage,
  missingForActive,
  needsActiveCheck,
  newCustomerPrimaryContactInput,
  normalizeContactPhone,
  pickCustomerInfoPatch,
  sortContacts,
  stripBillingFields,
} from "@/lib/crm/customer-info-model";
import { CUSTOMER_COLUMNS } from "@/lib/crm/customer-excel";

const FULL = { legalEntity: "Cty TNHH A", ownerId: "u1", hasActivePrimaryContact: true, contactUnknownReason: null };

test("AC2: thiếu pháp nhân / PIC / đầu mối chính (không lý do) → liệt kê đúng trường thiếu", () => {
  assert.deepEqual(missingForActive(FULL), []);
  assert.deepEqual(missingForActive({ ...FULL, legalEntity: "  " }), ["Pháp nhân ký HĐ"]);
  assert.deepEqual(missingForActive({ ...FULL, ownerId: null }), ["PIC nội bộ"]);
  assert.deepEqual(missingForActive({ ...FULL, hasActivePrimaryContact: false }), ["Đầu mối chính"]);
  assert.deepEqual(missingForActive({ legalEntity: null, ownerId: "", hasActivePrimaryContact: false, contactUnknownReason: "" }), [
    "Pháp nhân ký HĐ",
    "PIC nội bộ",
    "Đầu mối chính",
  ]);
  const msg = activeBlockedMessage(["Pháp nhân ký HĐ", "Đầu mối chính"]);
  assert.match(msg, /Thiếu: Pháp nhân ký HĐ, Đầu mối chính$/);
  assert.ok(isActiveBlockedMessage(msg));
  assert.ok(!isActiveBlockedMessage("Lỗi khác"));
});

test("OGS-128: mã thứ còn thiếu — tính trực tiếp và đọc lại từ câu báo (câu chữ không đổi)", () => {
  assert.deepEqual(missingCodesForActive(FULL), []);
  const none = { legalEntity: "", ownerId: null, hasActivePrimaryContact: false, contactUnknownReason: " " };
  assert.deepEqual(missingCodesForActive(none), ["legalEntity", "owner", "primaryContact"]);
  // Câu báo y như trước — giữ cho test cũ / MCP.
  assert.equal(activeBlockedMessage(missingForActive(none)), "Chưa chuyển sang Active được. Thiếu: Pháp nhân ký HĐ, PIC nội bộ, Đầu mối chính");
  // Đọc lại mã từ câu báo server gửi.
  assert.deepEqual(missingCodesFromActiveBlockedMessage("Chưa chuyển sang Active được. Thiếu: Pháp nhân ký HĐ"), ["legalEntity"]);
  assert.deepEqual(missingCodesFromActiveBlockedMessage(activeBlockedMessage(["Đầu mối chính", "PIC nội bộ"])), ["owner", "primaryContact"]);
  assert.deepEqual(missingCodesFromActiveBlockedMessage(activeBlockedMessage(missingForActive(none))), ["legalEntity", "owner", "primaryContact"]);
  // Câu khác / tên lạ → không có mã.
  assert.deepEqual(missingCodesFromActiveBlockedMessage("Lỗi khác. Thiếu: Pháp nhân ký HĐ"), []);
  assert.deepEqual(missingCodesFromActiveBlockedMessage("Chưa chuyển sang Active được. Thiếu: Thứ lạ"), []);
});

test("AC3: không có đầu mối nhưng có lý do chưa xác định đầu mối → đủ", () => {
  assert.deepEqual(missingForActive({ ...FULL, hasActivePrimaryContact: false, contactUnknownReason: "Khách chưa cử người" }), []);
});

test("chỉ kiểm khi ĐỔI sang Active (kể cả tạo mới chọn Active); đã Active thì không kiểm lại", () => {
  assert.equal(needsActiveCheck("Pitching", "Active"), true);
  assert.equal(needsActiveCheck(null, "active"), true);
  assert.equal(needsActiveCheck("Active", "Active"), false);
  assert.equal(needsActiveCheck("Active", "Pending"), false);
  assert.equal(needsActiveCheck("Pitching", "Sign off"), false);
  assert.equal(needsActiveCheck("Pitching", "Inactive/ Closed"), false);
});

test("AC5: email / SĐT sai dạng bị chặn; SĐT bỏ khoảng trắng, dấu chấm, gạch; cho + ở đầu", () => {
  assert.equal(normalizeContactPhone("0901 234.567"), "0901234567");
  assert.equal(normalizeContactPhone("+84-901-234-567"), "+84901234567");
  assert.equal(normalizeContactPhone("12ab"), null);
  assert.equal(normalizeContactPhone("1234567"), null);
  assert.equal(normalizeContactPhone("1234567890123456"), null);
  assert.equal(normalizeContactPhone("84+901234567"), null);

  assert.deepEqual(contactFieldErrors({ fullName: "A", email: "abc@", phone: "" }), { email: contactFieldErrors({ fullName: "A", email: "x", phone: "" }).email });
  assert.ok(contactFieldErrors({ fullName: "A", email: "", phone: "12ab" }).phone);
  assert.ok(contactFieldErrors({ fullName: " ", email: "", phone: "" }).fullName);
  assert.deepEqual(contactFieldErrors({ fullName: "A", email: "a@b.vn", phone: "0901234567" }), {});

  assert.equal(contactInputSchema.safeParse({ fullName: "A", email: "abc@" }).success, false);
  assert.equal(contactInputSchema.safeParse({ fullName: "A", phone: "12ab" }).success, false);
  const ok = contactInputSchema.parse({ fullName: " Nguyễn A ", phone: "0901 234 567", email: "", role: "DECISION", channel: "" });
  assert.equal(ok.fullName, "Nguyễn A");
  assert.equal(ok.phone, "0901234567");
  assert.equal(ok.email, null);
  assert.equal(ok.role, "DECISION");
  assert.equal(ok.channel, null);
  assert.equal(ok.isPrimary, false);
  assert.equal(ok.isActive, true);
  assert.equal(contactInputSchema.safeParse({ fullName: "A", role: "BOSS" }).success, false);
});

test("website phải bắt đầu bằng http:// hoặc https://", () => {
  assert.ok(isValidWebsite("https://arena.vn"));
  assert.ok(isValidWebsite("http://a.b"));
  assert.ok(!isValidWebsite("arena.vn"));
  assert.ok(!isValidWebsite("ftp://arena.vn"));
  assert.equal(customerInfoSchema.safeParse({ website: "arena.vn" }).success, false);
  assert.equal(customerInfoSchema.parse({ website: "" }).website, null);
  assert.equal(customerInfoSchema.parse({}).website, undefined);
});

test("AC7: người không có quyền hoá đơn — server bỏ qua giá trị gửi lên và không trả 3 trường ra", () => {
  const parsed = customerInfoSchema.parse({ legalEntity: "A", taxCode: "0101", invoiceName: "B", billingAddress: "C" });
  assert.deepEqual(pickCustomerInfoPatch(parsed, false), { legalEntity: "A" });
  assert.deepEqual(pickCustomerInfoPatch(parsed, true), { legalEntity: "A", taxCode: "0101", invoiceName: "B", billingAddress: "C" });

  const row = { id: "c1", name: "X", taxCode: "0101", invoiceName: "B", billingAddress: "C" };
  assert.deepEqual(stripBillingFields(row, false), { id: "c1", name: "X" });
  assert.equal(stripBillingFields(row, true), row);
});

test("AC8: file xuất khách không có cột hoá đơn", () => {
  const keys = CUSTOMER_COLUMNS.map((c) => String(c.key));
  for (const k of ["taxCode", "invoiceName", "billingAddress"]) assert.ok(!keys.includes(k), k);
  const headers = CUSTOMER_COLUMNS.map((c) => c.header.toLowerCase());
  assert.ok(!headers.some((h) => h.includes("mst") || h.includes("hoá đơn") || h.includes("hóa đơn")));
});

test("đầu mối: chính trước, còn hiệu lực trước hết hiệu lực, rồi theo ngày tạo", () => {
  const rows = [
    { id: "a", isPrimary: false, isActive: false, createdAt: "2026-01-01" },
    { id: "b", isPrimary: false, isActive: true, createdAt: "2026-01-03" },
    { id: "c", isPrimary: true, isActive: true, createdAt: "2026-01-04" },
    { id: "d", isPrimary: false, isActive: true, createdAt: "2026-01-02" },
  ];
  assert.deepEqual(sortContacts(rows).map((r) => r.id), ["c", "d", "b", "a"]);
});

test("OGS-128: đầu mối chính gửi kèm khi tạo khách — luôn là chính, còn hiệu lực; chỉ lấy 4 trường của form", () => {
  assert.equal(newCustomerPrimaryContactInput(undefined), null);
  assert.equal(newCustomerPrimaryContactInput(null), null);
  const input = newCustomerPrimaryContactInput({ fullName: " Lan ", title: "Giám đốc", phone: "0901 234 567", email: "lan@a.vn", role: "ACCOUNTING", isPrimary: false });
  assert.deepEqual(input, { fullName: " Lan ", title: "Giám đốc", phone: "0901 234 567", email: "lan@a.vn", isPrimary: true, isActive: true });
  const parsed = contactInputSchema.parse(input);
  assert.equal(parsed.fullName, "Lan");
  assert.equal(parsed.phone, "0901234567");
  assert.equal(parsed.isPrimary, true);
  assert.equal(parsed.role, null);
  // Thiếu họ tên / giá trị lạ → schema chặn.
  assert.equal(contactInputSchema.safeParse(newCustomerPrimaryContactInput({ phone: "0901234567" })).success, false);
  assert.equal(contactInputSchema.safeParse(newCustomerPrimaryContactInput("abc")).success, false);
  // Đủ pháp nhân + PIC + đầu mối chính vừa nhập → không còn thiếu gì để tạo khách Active.
  assert.deepEqual(missingCodesForActive({ legalEntity: "Cty A", ownerId: "u1", hasActivePrimaryContact: true, contactUnknownReason: null }), []);
});
