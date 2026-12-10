// node:test — chạy: node --import tsx --test src/lib/crm/customer-excel.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CUSTOMER_COLUMNS,
  closestMember,
  customFieldCell,
  guardExistingRows,
  importStatus,
  normalizePhone,
  parseCustomerImport,
  parseDateCell,
  type ImportContext,
} from "@/lib/crm/customer-excel";

const ctx: ImportContext = {
  sources: [
    { id: "f1", name: "Facebook Ads", active: true },
    { id: "f2", name: "Zalo", active: false },
  ],
  members: [{ id: "u1", username: "sale01", name: "Mai Phạm" }],
  customFields: [
    { id: "c1", name: "Tỉnh/Thành", type: "SELECT", options: JSON.stringify(["Hà Nội", "Cần Thơ"]), required: false },
  ],
  existing: [
    { id: "k1", code: "KH000001", name: "Khách cũ", phone: "0912 345 678", email: "old@x.vn" },
    { id: "k2", code: "CUS005", name: "Công ty ABC", phone: null, email: null },
  ],
};
const H = ["Mã KH", "Tên khách hàng", "Số điện thoại", "Email", "Công ty", "Nguồn lead", "Người phụ trách", "tinh/thanh"];

test("chuẩn hoá SĐT", () => {
  assert.equal(normalizePhone("+84 912.345.678"), "0912345678");
  assert.equal(normalizePhone("912345678"), "0912345678");
  assert.equal(normalizePhone("84912345678"), "0912345678");
  assert.equal(normalizePhone("12ab"), null);
});

test("ngày dd/mm/yyyy và yyyy-mm-dd", () => {
  assert.equal(parseDateCell("05/01/2026"), "2026-01-05");
  assert.equal(parseDateCell("2026-1-5"), "2026-01-05");
  assert.equal(parseDateCell("31/02/2026"), null);
});

test("checkbox Có / Không", () => {
  assert.equal(customFieldCell({ id: "x", name: "VIP", type: "CHECKBOX", options: null, required: false }, "Có"), "true");
  assert.throws(() => customFieldCell({ id: "x", name: "VIP", type: "CHECKBOX", options: null, required: false }, "hmm"));
});

test("thiếu cột Tên → lỗi cả file", () => {
  const r = parseCustomerImport([["SĐT"], ["0912"]], ctx);
  assert.match(r.fileError ?? "", /Tên khách hàng/);
});

test("dòng hợp lệ, lỗi, trùng SĐT, trùng trong file, trùng mã", () => {
  const r = parseCustomerImport(
    [
      H,
      ["", "Anh A", "0987 654 321", "", "Công ty A", "facebook ads", "mai pham", "ha noi"],
      ["", "", "0900000000", "", "", "", "", ""],
      ["", "Anh B", "912345678", "", "", "", "", ""],
      ["", "Anh A lặp", "+84987654321", "", "", "", "", ""],
      ["KH000001", "", "", "", "", "", "", ""],
      ["", "Anh C", "", "", "", "Zalo", "x@y.z", "Huế"],
      ["", "", "", "", "", "", "", ""],
    ],
    ctx,
  );
  assert.equal(r.fileError, null);
  assert.equal(r.rows.length, 6);
  const [a, missing, dupPhone, dupFile, byCode, bad] = r.rows;
  assert.deepEqual(a.errors, []);
  assert.equal(a.data.company, "Công ty A");
  assert.equal(a.data.leadSourceId, "f1");
  assert.equal(a.data.ownerId, "u1");
  assert.equal(a.data.custom.c1, "Hà Nội");
  assert.equal(importStatus(a, "skip").status, "create");
  assert.equal(importStatus(missing, "skip").status, "error");
  assert.deepEqual(dupPhone.match, { kind: "existing", customerId: "k1", by: "phone" });
  assert.equal(importStatus(dupPhone, "skip").status, "skip");
  assert.equal(importStatus(dupPhone, "update").status, "update");
  assert.deepEqual(dupFile.match, { kind: "dupInFile", firstRow: 2 });
  assert.equal(importStatus(dupFile, "update").message, "Trùng dòng 2");
  assert.deepEqual(byCode.match, { kind: "existing", customerId: "k1", by: "code" });
  assert.equal(byCode.errors.length, 0);
  // Anh C không có SĐT → vẫn hợp lệ (chỉ Tên bắt buộc); các cột phụ sai (nguồn ngừng dùng, người lạ, Huế) → cảnh báo, không chặn.
  assert.deepEqual(bad.errors, []);
  assert.equal(importStatus(bad, "skip").status, "create");
  assert.equal(bad.warnings?.length, 3);
});

test("chỉ Tên bắt buộc; cột phụ sai bị bỏ qua, dòng vẫn tạo", () => {
  const r = parseCustomerImport(
    [H, ["", "Anh D", "0911 222 333", "khong-phai-email", "", "Nguồn lạ", "ai-do", "Huế"]],
    ctx,
  );
  const [row] = r.rows;
  assert.deepEqual(row.errors, []);
  assert.equal(row.warnings?.length, 4);
  assert.equal(row.data.email, undefined);
  assert.equal(row.data.leadSourceId, undefined);
  assert.equal(row.data.ownerId, undefined);
  assert.deepEqual(row.data.custom, {});
  assert.equal(row.data.phone, "0911 222 333");
  const st = importStatus(row, "skip");
  assert.equal(st.status, "create");
  assert.match(st.message ?? "", /bỏ qua/);
});

test("Mã KH lạ (từ hệ thống khác): khớp SĐT thì cập nhật khách đó, không thì tạo khách mới mã CUS; mã lạ chỉ cảnh báo (OGS-93)", () => {
  const r = parseCustomerImport(
    [H, ["CRM-2384", "Cửa hàng Đạt", "0888610240", "", "", "", "", ""], ["CRM-2383", "Trùng SĐT cũ", "0912345678", "", "", "", "", ""], ["CRM-2382", "", "", "", "", "", "", ""]],
    ctx,
  );
  const [fresh, dupPhone, noName] = r.rows;
  assert.deepEqual(fresh.errors, []);
  assert.deepEqual(fresh.match, { kind: "new" });
  assert.ok(!("legacyCode" in fresh.data), "OGS-93: mã lạ không còn lưu vào Mã cũ");
  assert.deepEqual(fresh.warnings, ['Mã KH "CRM-2384" chưa có trong space — bỏ qua, khách mới nhận mã CUS tự cấp']);
  assert.equal(importStatus(fresh, "skip").status, "create");
  assert.deepEqual(dupPhone.match, { kind: "existing", customerId: "k1", by: "phone" });
  assert.deepEqual(noName.errors, ["Thiếu Tên khách hàng"]);
});

test("dòng trùng khách không được cập nhật (của người khác): chế độ Cập nhật = lỗi dòng, Bỏ qua không đổi", () => {
  const r = parseCustomerImport([H, ["", "Anh A", "0987 654 321", "", "", "", "", ""], ["", "Anh B", "912345678", "", "", "", "", ""]], ctx);
  const seen: string[] = [];
  const guarded = guardExistingRows(r.rows, (customerId) => {
    seen.push(customerId);
    return "Khách của người khác";
  });
  assert.deepEqual(seen, ["k1"], "chỉ hỏi dòng trùng khách có sẵn");
  const [created, dup] = guarded;
  assert.equal(created, r.rows[0], "dòng tạo mới giữ nguyên");
  assert.equal(r.rows[1].match.kind === "existing" && r.rows[1].match.blocked, undefined, "không sửa mảng gốc");
  assert.deepEqual(importStatus(dup, "update"), { status: "error", message: "Trùng SĐT — Khách của người khác" });
  assert.equal(importStatus(dup, "skip").status, "skip");
  assert.equal(importStatus(guardExistingRows(r.rows, () => null)[1], "update").status, "update");
});

test("cột Tỉnh thành: chuẩn hoá về tên chuẩn, tên lạ giữ nguyên", () => {
  const r = parseCustomerImport(
    [["Tên khách hàng", "Số điện thoại", "Tỉnh thành"], ["A", "0911000001", "khánh hoà"], ["B", "0911000002", "Tỉnh Cần Thơ"], ["C", "0911000003", "Bình Dương"]],
    ctx,
  );
  assert.deepEqual(r.rows.map((x) => x.data.province), ["Khánh Hòa", "Cần Thơ", "Bình Dương"]);
});

test("Không có mã trong file → không đặt mã (tự sinh); mã có sẵn trong space → cập nhật khách đó, không đổi mã", () => {
  const r = parseCustomerImport([H, ["", "Khách không mã", "0911000009", "", "", "", "", ""], ["KH000001", "", "", "", "", "", "", ""]], ctx);
  assert.ok(!("legacyCode" in r.rows[0].data));
  assert.deepEqual(r.rows[1].match, { kind: "existing", customerId: "k1", by: "code" });
  assert.ok(!("legacyCode" in r.rows[1].data));
});

test("2 dòng cùng mã lạ trong file → dòng sau báo trùng", () => {
  const r = parseCustomerImport([H, ["X-1", "A", "0911000001", "", "", "", "", ""], ["X-1", "B", "0911000002", "", "", "", "", ""]], ctx);
  assert.deepEqual(r.rows[1].match, { kind: "dupInFile", firstRow: 2 });
});

test("Người phụ trách gần đúng: ghép theo từ trong tên, không đoán khi hoà hoặc không giống", () => {
  const team = [
    { id: "a", username: "admin", name: "Thắng Đặng" },
    { id: "l", username: "lan", name: "Lan Trần" },
    { id: "d", username: "duc", name: "Đức Hoàng" },
    { id: "m", username: "mai", name: "Mai Phạm" },
    { id: "k", username: "khoa", name: "Khoa Võ" },
    { id: "t", username: "tuan", name: "Tuấn Nguyễn" },
    { id: "h", username: "huy", name: "Huy Lê" },
    { id: "b", username: "binh", name: "Bình Ngô" },
  ];
  assert.equal(closestMember("Nguyen Vu", team)?.id, "t");
  assert.equal(closestMember("Lân Phi", team)?.id, "l");
  assert.equal(closestMember("Lê Quốc Đạt", team)?.id, "h");
  assert.equal(closestMember("Unassigned", team), null);
  assert.equal(closestMember("quốc huỳnh", team), null);
  assert.equal(closestMember("Anh Trần Lê", team), null, "Lan Trần và Huy Lê điểm ngang nhau → không đoán");
  const r = parseCustomerImport([H, ["", "A", "0911000001", "", "", "", "Nguyen Vu", ""]], { ...ctx, members: team });
  assert.equal(r.rows[0].data.ownerId, "t");
  assert.match(r.rows[0].warnings?.join(";") ?? "", /Tuấn Nguyễn/);
});

test("file chỉ có cột Tên: dòng chỉ có tên hợp lệ, mã trống = tự sinh, không gộp các dòng trống SĐT; thiếu tên = lỗi", () => {
  const r = parseCustomerImport([["Tên khách hàng"], ["Khách 1"], ["Khách 3"], [""], ["Khách 2"]], ctx);
  assert.equal(r.fileError, null);
  assert.equal(r.rows.length, 3, "dòng trống bị bỏ qua");
  for (const row of r.rows) {
    assert.deepEqual(row.errors, []);
    assert.deepEqual(row.match, { kind: "new" }, "không SĐT / mã / email → khách mới, không trùng dòng");
    assert.ok(!("legacyCode" in row.data), "mã trống → server tự cấp CUS");
    assert.equal(row.data.phone, undefined);
    assert.equal(importStatus(row, "skip").status, "create");
  }
  const noName = parseCustomerImport([H, ["", "", "0901234567", "", "", "", "", ""]], ctx).rows[0];
  assert.deepEqual(noName.errors, ["Thiếu Tên khách hàng"]);
});

test("SĐT nhập gì cũng nhận: giữ nguyên chuỗi (chỉ trim), không lỗi, SĐT lạ không gộp / không báo trùng", () => {
  const weird = ["081256744408125432222", "+16479460088", "N/A", "048911", "12ab", "  abc ### xyz  ", "0912-345-678 (nhà)", "+84 (0) 912", "☎ gọi sau"];
  const r = parseCustomerImport([H, ...weird.map((p, i) => ["", `Khách ${i}`, p, "", "", "", "", ""]), ["", "Khách trống", "   ", "", "", "", "", ""]], ctx);
  assert.equal(r.rows.length, weird.length + 1);
  weird.forEach((p, i) => {
    assert.deepEqual(r.rows[i].errors, []);
    assert.equal(r.rows[i].data.phone, p.trim());
    assert.deepEqual(r.rows[i].match, { kind: "new" });
    assert.equal(importStatus(r.rows[i], "skip").status, "create");
  });
  assert.equal(r.rows[weird.length].data.phone, undefined, "SĐT trống → null / không ghi");
  // Hai dòng cùng SĐT lạ không bị coi là trùng nhau.
  const same = parseCustomerImport([H, ["", "A", "abc", "", "", "", "", ""], ["", "B", "abc", "", "", "", "", ""]], ctx);
  assert.deepEqual(same.rows.map((x) => x.match), [{ kind: "new" }, { kind: "new" }]);
  // SĐT đọc được vẫn dùng so trùng với khách có sẵn nhưng lưu nguyên chuỗi nhập.
  const dup = parseCustomerImport([H, ["", "Y", "+84 912.345.678", "", "", "", "", ""]], ctx).rows[0];
  assert.deepEqual(dup.match, { kind: "existing", customerId: "k1", by: "phone" });
  assert.equal(dup.data.phone, "+84 912.345.678");
});

test("SĐT quá 50 ký tự (giới hạn cột DB): cắt bớt + cảnh báo, không chặn dòng", () => {
  const row = parseCustomerImport([H, ["", "Anh F", "9".repeat(80), "", "", "", "", ""]], ctx).rows[0];
  assert.deepEqual(row.errors, []);
  assert.equal(row.data.phone?.length, 50);
  assert.match(row.warnings?.join() ?? "", /cắt bớt/);
});

// OGS-16: bỏ cột "Loại liên hệ" (B2B) — file cũ còn cột này vẫn nhập, cột bị bỏ qua lặng lẽ, không báo lỗi / cảnh báo.
test("file cũ còn cột Loại liên hệ: không lỗi, không cảnh báo, không ghi loại liên hệ", () => {
  assert.ok(!CUSTOMER_COLUMNS.some((c) => c.header === "Loại liên hệ"), "file mẫu / file xuất không còn cột Loại liên hệ");
  const r = parseCustomerImport(
    [
      ["Tên khách hàng", "Loại liên hệ"],
      ["CTV Minh", "B2B"],
      ["Khách lạ", "Đại lý"],
    ],
    ctx,
  );
  assert.equal(r.fileError, null);
  assert.deepEqual(r.ignoredHeaders, []);
  for (const row of r.rows) {
    assert.deepEqual(row.errors, []);
    assert.deepEqual(row.warnings ?? [], []);
    assert.ok(!("contactType" in row.data));
    assert.equal(importStatus(row, "skip").status, "create");
  }
});

test("OGS-57 trùng tên: dòng mới trùng khách đã có / dòng trước trong file → lỗi dòng; các dòng khác vẫn tạo", () => {
  const r = parseCustomerImport(
    [["Tên khách hàng", "Mã cũ"], ["  công ty   abc ", ""], ["Khách mới", "KH000123"], ["KHÁCH MỚI", ""], ["Khách khác", ""]],
    ctx,
  );
  const [dupOld, fresh, dupFile, other] = r.rows;
  assert.deepEqual(dupOld.errors, ["Trùng tên khách đã có: CUS005 – Công ty ABC"]);
  assert.equal(importStatus(dupOld, "skip").status, "error");
  assert.deepEqual(fresh.errors, []);
  assert.ok(!("legacyCode" in fresh.data), "OGS-93: cột Mã cũ của file cũ bị bỏ qua, không ghi");
  assert.deepEqual(r.ignoredHeaders, [], "cột Mã cũ bỏ qua lặng lẽ (không báo cột lạ)");
  assert.deepEqual(dupFile.errors, ["Trùng tên với dòng 3"]);
  assert.equal(importStatus(other, "skip").status, "create");
});

test("OGS-57 dòng cập nhật đổi tên trùng khách khác → không cập nhật (chế độ Cập nhật = lỗi)", () => {
  const r = parseCustomerImport([["Mã KH", "Tên khách hàng"], ["KH000001", "Công ty  ABC"], ["KH000001", "khách CŨ"]], ctx);
  assert.equal(r.fileError, null);
  const [rename] = r.rows;
  assert.equal(importStatus(rename, "skip").status, "skip");
  assert.deepEqual(importStatus(rename, "update"), { status: "error", message: "Trùng Mã KH — đổi tên trùng khách đã có CUS005 – Công ty ABC" });
  const own = parseCustomerImport([["Mã KH", "Tên khách hàng"], ["KH000001", "khách CŨ"]], ctx).rows[0];
  assert.equal(importStatus(own, "update").status, "update", "đổi hoa thường tên của chính mình → được");
});
