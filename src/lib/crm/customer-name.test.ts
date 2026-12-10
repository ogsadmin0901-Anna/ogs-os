// node:test — chạy: node --import tsx --test src/lib/crm/customer-name.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { duplicateNameMessage, findDuplicateName, nameKeyChanged, normalizeCustomerName, normalizedNameFix } from "@/lib/crm/customer-name";

test("chuẩn hoá tên: cắt khoảng trắng đầu / cuối, gộp khoảng trắng, chữ thường, giữ dấu", () => {
  assert.equal(normalizeCustomerName("  công ty   abc "), "công ty abc");
  assert.equal(normalizeCustomerName("Công ty ABC"), "công ty abc");
  assert.equal(normalizeCustomerName("Công\tty\n ABC"), "công ty abc");
  assert.notEqual(normalizeCustomerName("Cong ty ABC"), normalizeCustomerName("Công ty ABC"), "khác dấu = khác tên");
  assert.equal(normalizeCustomerName("Công ty".normalize("NFD")), "công ty", "chữ tổ hợp (NFD) khớp chữ dựng sẵn");
});

test("AC2: đã có \"Công ty ABC\" → \"  công ty   abc \" bị báo trùng kèm mã", () => {
  const list = [{ id: "a", code: "CUS005", name: "Công ty ABC" }, { id: "b", code: null, name: "Khác" }];
  const dup = findDuplicateName("  công ty   abc ", list);
  assert.equal(dup?.id, "a");
  assert.equal(duplicateNameMessage(dup!), "Đã có khách tên này: CUS005 – Công ty ABC");
  assert.equal(findDuplicateName("Công ty ABC", list, "a"), null, "bỏ qua chính khách đang sửa");
  assert.equal(findDuplicateName("   ", list), null);
  assert.equal(duplicateNameMessage({ code: null, name: "X" }), "Đã có khách tên này: X");
});

test("đổi tên chỉ khác hoa thường / khoảng trắng của chính mình → không kiểm trùng", () => {
  assert.equal(nameKeyChanged("Công ty ABC", " công TY  abc"), false);
  assert.equal(nameKeyChanged("Công ty ABC", "Công ty XYZ"), true);
});

test("normalizedNameFix: sửa tên chuẩn hoá lower() locale C để lại chữ hoa tiếng Việt; đã đúng / tên rỗng → bỏ qua (OGS-84)", () => {
  assert.equal(normalizedNameFix({ name: "CÔNG TY ABC", normalizedName: "cÔng ty abc" }), "công ty abc");
  assert.equal(normalizedNameFix({ name: "Công ty  ABC ", normalizedName: "" }), "công ty abc");
  assert.equal(normalizedNameFix({ name: "Công ty ABC", normalizedName: "công ty abc" }), null);
  assert.equal(normalizedNameFix({ name: "   ", normalizedName: "" }), null);
  // Chạy lại sau khi đã ghi → không còn gì để sửa.
  const fixed = normalizedNameFix({ name: "ĐẠI LÝ Ánh Dương", normalizedName: "ĐẠi lÝ Ánh dương" });
  assert.equal(fixed, "đại lý ánh dương");
  assert.equal(normalizedNameFix({ name: "ĐẠI LÝ Ánh Dương", normalizedName: fixed! }), null);
});
