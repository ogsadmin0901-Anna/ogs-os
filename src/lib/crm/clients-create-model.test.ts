import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CLIENT_CREATE_MSG,
  cleanBrandLogoUrl,
  contactPayloads,
  createClientProblem,
  emptyContact,
  emptyCreateClientDraft,
  normalizeChannels,
  paymentTermChoice,
  paymentTermDays,
} from "./clients-create-model";

// OGS-247 — form Tạo khách hàng (W24) / Tạo Nhãn hàng (W19).

test("chỉ bắt buộc Tên khách", () => {
  const d = emptyCreateClientDraft();
  assert.deepEqual(createClientProblem(d), { field: "name", message: CLIENT_CREATE_MSG.nameRequired });
  assert.equal(createClientProblem({ ...d, name: "  " })?.message, "Cần nhập Tên khách.");
  assert.equal(createClientProblem({ ...d, name: "Khách mới" }), null);
});

test("điều khoản thanh toán: Chọn sau = trống, 4 mức số ngày, giá trị lạ bị chặn", () => {
  assert.equal(paymentTermDays(""), null);
  assert.equal(paymentTermDays("0"), 0);
  assert.equal(paymentTermDays("30"), 30);
  assert.equal(paymentTermDays("45"), undefined);
  assert.equal(createClientProblem({ ...emptyCreateClientDraft(), name: "A", paymentTerm: "45" })?.field, "paymentTerm");
  assert.equal(paymentTermChoice(15), "15");
  assert.equal(paymentTermChoice(45), "");
  assert.equal(paymentTermChoice(null), "");
});

test("kênh: đúng thứ tự, bỏ trùng / lạ; kênh lạ bị chặn", () => {
  assert.deepEqual(normalizeChannels(["ZALO", "SHOPEE", "SHOPEE", "x"]), ["SHOPEE", "ZALO"]);
  assert.equal(createClientProblem({ ...emptyCreateClientDraft(), name: "A", channels: ["x"] })?.field, "channels");
});

test("đầu mối: bỏ cụm trống, thiếu Họ tên báo theo số thứ tự, chỉ 1 đầu mối chính, Hóa đơn & thanh toán = loại Finance, Zalo = kênh Zalo", () => {
  const a = { ...emptyContact(0), fullName: "Lan", role: "ACCOUNTING" as const, zalo: true, primary: true };
  const blank = emptyContact(1);
  const b = { ...emptyContact(2), fullName: "Minh", primary: true };
  const ok = contactPayloads([a, blank, b]);
  assert.ok(ok.ok);
  assert.equal(ok.value.length, 2);
  assert.equal(ok.value[0].type, "FINANCE");
  assert.equal(ok.value[0].channel, "ZALO");
  assert.equal(ok.value[0].isPrimary, true);
  assert.equal(ok.value[1].type, "COMMERCIAL");
  assert.equal(ok.value[1].isPrimary, false);

  const bad = contactPayloads([a, { ...emptyContact(1), phone: "0901" }]);
  assert.deepEqual(bad, { ok: false, error: "Cần nhập Họ tên cho đầu mối thứ 2.", index: 1 });
  assert.equal(createClientProblem({ ...emptyCreateClientDraft(), name: "A", contacts: [a, { ...emptyContact(1), email: "x@y.vn" }] })?.index, 1);
});

test("logo nhãn: chỉ nhận tệp đã tải lên cho đúng khách cha", () => {
  const base = "https://cdn.example.com";
  assert.deepEqual(cleanBrandLogoUrl("", base, "c1"), { value: null });
  assert.deepEqual(cleanBrandLogoUrl(`${base}/brand-logos/c1-1700000000000-logo.png`, base, "c1"), { value: `${base}/brand-logos/c1-1700000000000-logo.png` });
  assert.ok("error" in cleanBrandLogoUrl(`${base}/brand-logos/c2-1700000000000-logo.png`, base, "c1"));
  assert.ok("error" in cleanBrandLogoUrl("https://evil.example/brand-logos/c1-1-a.png", base, "c1"));
  assert.ok("error" in cleanBrandLogoUrl(`${base}/brand-logos/c1-1-../x.png`, base, "c1"));
  assert.ok("error" in cleanBrandLogoUrl(`${base}/brand-logos/c1-1-a.png`, undefined, "c1"));
});

test("đầu mối: dữ liệu máy khách gửi sai kiểu (không phải chuỗi / không phải object) không làm sập máy chủ", () => {
  const weird = [null, 5, { fullName: 7, title: ["x"], phone: null, email: undefined, role: 3, zalo: "yes", primary: "yes" }] as unknown as Parameters<typeof contactPayloads>[0];
  assert.deepEqual(contactPayloads(weird), { ok: true, value: [] });
  const named = contactPayloads([{ fullName: "An", title: 1, phone: "", email: "", role: "X", zalo: "yes", primary: "yes" }] as unknown as Parameters<typeof contactPayloads>[0]);
  assert.ok(named.ok);
  assert.deepEqual(named.ok && named.value[0], {
    fullName: "An",
    title: null,
    phone: null,
    email: null,
    role: null,
    channel: null,
    isPrimary: false,
    isActive: true,
    type: "COMMERCIAL",
  });
});
