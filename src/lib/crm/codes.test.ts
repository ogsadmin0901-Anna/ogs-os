// node:test — chạy: node --import tsx --test src/lib/crm/codes.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { codeNumber, formatCode } from "@/lib/crm/codes";

test("formatCode: đệm số 0 theo tiền tố (KH 6 số, CD 4 số)", () => {
  assert.equal(formatCode("KH", 1), "KH000001");
  assert.equal(formatCode("KH", 123456), "KH123456");
  assert.equal(formatCode("CD", 7), "CD0007");
  assert.equal(formatCode("CD", 12345), "CD12345");
});

test("codeNumber: đọc số thứ tự, mã khác tiền tố / không phải số → null", () => {
  assert.equal(codeNumber("KH000123", "KH"), 123);
  assert.equal(codeNumber("CD0009", "CD"), 9);
  assert.equal(codeNumber("CD0009", "KH"), null);
  assert.equal(codeNumber("KH12A", "KH"), null);
  assert.equal(codeNumber("KH", "KH"), null);
  assert.equal(codeNumber(null, "KH"), null);
});

test("formatCode CUS (OGS-57): đệm 3 chữ số, từ 1000 thành 4 chữ số", () => {
  assert.equal(formatCode("CUS", 1), "CUS001");
  assert.equal(formatCode("CUS", 6), "CUS006");
  assert.equal(formatCode("CUS", 999), "CUS999");
  assert.equal(formatCode("CUS", 1000), "CUS1000");
  assert.equal(codeNumber("CUS007", "CUS"), 7);
  assert.equal(codeNumber("KH000007", "CUS"), null);
});
