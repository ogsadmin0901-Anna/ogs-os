import { test } from "node:test";
import assert from "node:assert/strict";
import { BUILTIN_CUSTOMER_COLUMNS, type CustomerColumnDef } from "./customer-list-columns";
import {
  buildSheetColumns,
  cellLockReason,
  cellOptions,
  chunkCells,
  CONTACT_TYPE_INVALID,
  CONTACT_TYPE_REQUIRED,
  contactTypeMoveNotice,
  displayValue,
  editText,
  isPickerOnlyColumn,
  isRequiredColumn,
  isWritableSheetColumn,
  NO_SUCH_OPTION,
  productLineValue,
  STAGE_REQUIRED,
  stageSaveFailed,
  parseCellText,
  parseCustomerView,
  phoneConflict,
  saveSummary,
  SHEET_COMPUTED,
  SHEET_LOCATION_HINT,
  SHEET_NO_EDIT,
  SHEET_NO_REASSIGN,
  storedValue,
  type SheetColumn,
  type SheetCustomer,
  type SheetLookups,
} from "./customer-sheet-model";

const cols = (...keys: string[]): CustomerColumnDef[] => keys.map((k) => BUILTIN_CUSTOMER_COLUMNS.find((c) => c.key === k)!);
const lookups: SheetLookups = {
  members: [
    { id: "u1", name: "Nguyễn Văn A" },
    { id: "u2", name: "Trần Thị B" },
  ],
  sources: [
    { id: "s1", name: "Facebook", active: true },
    { id: "s2", name: "Hội chợ", active: false },
  ],
};
const fields = [
  { id: "f1", name: "Hạng", type: "SELECT", options: JSON.stringify(["Vàng", "Bạc"]) },
  { id: "f2", name: "Số bàn", type: "NUMBER" },
  { id: "f3", name: "Ngày ký", type: "DATE" },
  { id: "f4", name: "Kênh", type: "MULTI_SELECT", options: JSON.stringify(["Zalo", "Facebook"]) },
  { id: "f5", name: "Đã gặp", type: "CHECKBOX" },
];
const sheetCols = buildSheetColumns([...cols("name", "phone", "owner", "source", "openDeals", "tags", "country"), ...fields.map((f) => ({ key: `cf:${f.id}`, label: f.name, group: "custom" as const, defaultVisible: false }))], fields);
const col = (key: string) => sheetCols.find((c) => c.key === key)!;

const customer: SheetCustomer = {
  id: "c1",
  name: "Cửa hàng Sao Mai",
  phone: "0901 234 567",
  email: null,
  company: null,
  tags: "vip, đại lý",
  owner: { id: "u9", name: "Người đã rời" },
  leadSource: { id: "s2", name: "Hội chợ" },
  country: "Việt Nam",
};

test("buildSheetColumns: Nguồn là ô chọn nguồn lead, cột tính ra chỉ xem, cột tuỳ chỉnh theo kiểu", () => {
  assert.deepEqual(
    sheetCols.map((c) => [c.key, c.kind]),
    [
      ["name", "text"],
      ["phone", "text"],
      ["owner", "select"],
      ["leadSource", "select"],
      ["openDeals", "readonly"],
      ["tags", "multi"],
      ["country", "text"],
      ["cf:f1", "select"],
      ["cf:f2", "text"],
      ["cf:f3", "text"],
      ["cf:f4", "multi"],
      ["cf:f5", "select"],
    ],
  );
  assert.equal(col("leadSource").label, "Nguồn lead");
});

test("storedValue / displayValue: ô chọn lưu id, hiện tên; PIC đã rời space vẫn hiện tên", () => {
  assert.equal(storedValue(customer, "owner", {}), "u9");
  assert.equal(displayValue(col("owner"), "u9", lookups, customer), "Người đã rời");
  assert.equal(displayValue(col("leadSource"), "s2", lookups, customer), "Hội chợ");
  assert.equal(storedValue(customer, "openDeals", {}), null);
  assert.equal(storedValue(customer, "cf:f3", { c1: { f3: "2026-11-05" } }), "2026-11-05");
  assert.equal(displayValue(col("cf:f3"), "2026-11-05", lookups), "05/11/2026");
  assert.equal(editText(col("cf:f3"), "2026-11-05"), "05/11/2026");
  assert.equal(displayValue(col("tags"), "vip,  đại lý,,", lookups), "vip, đại lý");
});

test("parseCellText: ô chọn khớp chữ không phân biệt hoa thường, không khớp → lỗi", () => {
  assert.deepEqual(parseCellText(col("owner"), "  trần thị b ", lookups), { ok: true, value: "u2" });
  assert.deepEqual(parseCellText(col("owner"), "Chưa gán", lookups), { ok: true, value: null });
  assert.deepEqual(parseCellText(col("owner"), "Lê Văn C", lookups), { ok: false, error: NO_SUCH_OPTION });
  assert.deepEqual(parseCellText(col("leadSource"), "FACEBOOK", lookups), { ok: true, value: "s1" });
  assert.deepEqual(parseCellText(col("cf:f1"), "vàng", lookups), { ok: true, value: "Vàng" });
  assert.deepEqual(parseCellText(col("cf:f1"), "Kim cương", lookups), { ok: false, error: NO_SUCH_OPTION });
});

test("parseCellText: nguồn lead ngừng dùng chỉ nhận khi đang là giá trị của ô", () => {
  assert.deepEqual(parseCellText(col("leadSource"), "Hội chợ", lookups), { ok: false, error: NO_SUCH_OPTION });
  assert.deepEqual(parseCellText(col("leadSource"), "Hội chợ", lookups, "s2"), { ok: true, value: "s2" });
});

test("parseCellText: tên trống báo lỗi; ô khác trống = xoá giá trị", () => {
  assert.deepEqual(parseCellText(col("name"), "   ", lookups), { ok: false, error: "Tên khách hàng không được để trống" });
  assert.deepEqual(parseCellText(col("phone"), "", lookups), { ok: true, value: null });
  assert.deepEqual(parseCellText(col("cf:f1"), "", lookups), { ok: true, value: null });
});

test("parseCellText: tag bỏ trùng / trống; chọn nhiều tuỳ chỉnh phải có trong danh sách", () => {
  assert.deepEqual(parseCellText(col("tags"), "vip, VIP , mới,", lookups), { ok: true, value: "vip, mới" });
  assert.deepEqual(parseCellText(col("cf:f4"), "zalo, Facebook", lookups), { ok: true, value: "Zalo,Facebook" });
  assert.equal(parseCellText(col("cf:f4"), "Zalo, TikTok", lookups).ok, false);
});

test("parseCellText: số / ngày / có-không của trường tuỳ chỉnh", () => {
  assert.deepEqual(parseCellText(col("cf:f2"), "1.200", lookups), { ok: true, value: "1200" });
  assert.equal(parseCellText(col("cf:f2"), "mười", lookups).ok, false);
  assert.deepEqual(parseCellText(col("cf:f3"), "5/11/2026", lookups), { ok: true, value: "2026-11-05" });
  assert.deepEqual(parseCellText(col("cf:f3"), "2026-02-30", lookups).ok, false);
  assert.deepEqual(parseCellText(col("cf:f5"), "Có", lookups), { ok: true, value: "true" });
  assert.deepEqual(parseCellText(col("cf:f5"), "không", lookups), { ok: true, value: "false" });
});

test("cellLockReason: cột tính ra, thiếu quyền sửa khách, đổi PIC cần quyền sửa của người khác", () => {
  const all = { edit: true, delete: true, reassign: true };
  const own = { edit: true, delete: true, reassign: false };
  const none = { edit: false, delete: false, reassign: false };
  assert.equal(cellLockReason(col("openDeals"), all), SHEET_COMPUTED);
  assert.equal(cellLockReason(col("phone"), none), SHEET_NO_EDIT);
  assert.equal(cellLockReason(col("owner"), own), SHEET_NO_REASSIGN);
  assert.equal(cellLockReason(col("phone"), own), null);
  assert.equal(cellLockReason(col("owner"), all), null);
});

test("cellOptions: ô chọn 1 có lựa chọn để trống đầu tiên; chọn nhiều không có", () => {
  const owner = cellOptions(col("owner"), lookups, null);
  assert.deepEqual(owner[0], { value: "", label: "Chưa gán" });
  assert.equal(owner.length, 3);
  assert.equal(cellOptions(col("cf:f4"), lookups, null)[0].value, "Zalo");
});

test("phoneConflict: so SĐT đã chuẩn hoá, bỏ qua chính khách đó và SĐT lạ", () => {
  const taken = new Map([["0901234567", { id: "c2", name: "Nguyễn Văn A" }]]);
  assert.equal(phoneConflict("+84 901 234 567", "c1", taken), "Nguyễn Văn A");
  assert.equal(phoneConflict("0901.234.567", "c2", taken), null);
  assert.equal(phoneConflict("abc", "c1", taken), null);
  assert.equal(phoneConflict(null, "c1", taken), null);
});

test("phoneConflict: ghi lại đúng SĐT đang lưu của khách (hoàn tác, dữ liệu cũ đã trùng) không báo trùng", () => {
  const taken = new Map([["0901234567", { id: "c2", name: "Nguyễn Văn A" }]]);
  assert.equal(phoneConflict("0901234567", "c1", taken, "0901 234 567"), null);
  assert.equal(phoneConflict("0901234567", "c1", taken, "0909999999"), "Nguyễn Văn A");
  assert.equal(phoneConflict("0901234567", "c1", taken, null), "Nguyễn Văn A");
});

test("isWritableSheetColumn: chỉ cột sửa được của Sheet", () => {
  assert.ok(isWritableSheetColumn("phone"));
  assert.ok(isWritableSheetColumn("cf:abc"));
  assert.ok(isWritableSheetColumn("strengths"));
  assert.ok(!isWritableSheetColumn("openDeals"));
  for (const key of ["sku", "premiseType", "software", "clubTables", "crmTrialDate", "rankingDate"]) assert.ok(!isWritableSheetColumn(key), key);
  assert.ok(!isWritableSheetColumn("spaceId"));
  assert.ok(!isWritableSheetColumn("constructor"));
});

test("chunkCells / saveSummary / parseCustomerView", () => {
  assert.deepEqual(chunkCells([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.equal(chunkCells(Array.from({ length: 1001 }, (_, i) => i)).length, 3);
  assert.equal(saveSummary(12, 0), "Đã lưu 12 ô");
  assert.equal(saveSummary(10, 2), "Đã lưu 10 ô, 2 ô lỗi — xem ô tô đỏ");
  assert.equal(parseCustomerView("sheet"), "sheet");
  assert.equal(parseCustomerView("lạ"), "list");
  assert.equal(parseCustomerView(null), "list");
});

test("SheetColumn của trường dạng chữ dài cho xuống dòng", () => {
  const c: SheetColumn = buildSheetColumns(cols("notes"), [])[0];
  assert.equal(c.long, true);
  assert.equal(c.kind, "text");
});

// ---------- EXC-2191: Nhóm khách, Product line, Stage ----------

const crmLookups: SheetLookups = {
  ...lookups,
  groups: [
    { id: "g1", name: "Khách lớn", active: true },
    { id: "g2", name: "Nhóm cũ", active: false },
  ],
  productLines: [
    { id: "p2", name: "Bàn Pool" },
    { id: "p1", name: "Bảng điểm" },
    { id: "p3", name: "Nỉ" },
  ],
  stages: [
    { id: "st1", name: "Chưa tiếp cận" },
    { id: "st2", name: "Đã liên hệ" },
  ],
};
const crmCols = buildSheetColumns(cols("name", "customerGroup", "productLines", "stage"), []);
const crmCol = (key: string) => crmCols.find((c) => c.key === key)!;
const crmCustomer: SheetCustomer = {
  ...customer,
  customerGroupId: "g2",
  customerStageId: "st2",
  productLines: [{ productId: "p3", product: { name: "Nỉ" } }, { productId: "p9", product: { name: "Line đã xoá khỏi danh mục" } }],
};

test("EXC-2191: Nhóm khách / Stage là ô chọn 1, Product line là ô chọn nhiều, đều sửa được", () => {
  assert.deepEqual(crmCols.map((c) => [c.key, c.kind]), [["name", "text"], ["customerGroup", "select"], ["productLines", "multi"], ["stage", "select"]]);
  for (const k of ["customerGroup", "productLines", "stage"]) assert.ok(isWritableSheetColumn(k), k);
  assert.equal(cellLockReason(crmCol("stage"), { edit: false, reassign: false, delete: false }), SHEET_NO_EDIT);
  assert.equal(cellLockReason(crmCol("productLines"), { edit: true, reassign: false, delete: false }), null);
});

test("EXC-2191: giá trị lưu + chữ hiện của 3 ô mới", () => {
  assert.equal(storedValue(crmCustomer, "customerGroup", {}), "g2");
  assert.equal(storedValue(crmCustomer, "stage", {}), "st2");
  assert.equal(storedValue(crmCustomer, "productLines", {}), "p3,p9");
  assert.equal(displayValue(crmCol("customerGroup"), "g2", crmLookups), "Nhóm cũ");
  assert.equal(displayValue(crmCol("stage"), "st2", crmLookups), "Đã liên hệ");
  // Tên theo ABC tiếng Việt; id không còn trong danh mục vẫn hiện tên đang lưu của khách.
  assert.equal(displayValue(crmCol("productLines"), "p3,p9,p1", crmLookups, crmCustomer), "Bảng điểm, Line đã xoá khỏi danh mục, Nỉ");
  assert.equal(storedValue({ ...customer }, "productLines", {}), null);
});

test("EXC-2191: productLineValue bỏ trùng, không phụ thuộc thứ tự tick", () => {
  assert.equal(productLineValue(["p2", "p1", "p2"]), "p1,p2");
  assert.equal(productLineValue(["p1", "p2"]), productLineValue(["p2", "p1"]));
  assert.equal(productLineValue([]), null);
});

test("EXC-2191: lựa chọn Nhóm khách chỉ nhóm đang dùng (+ nhóm khách đang ở), Stage không có lựa chọn trống", () => {
  assert.deepEqual(cellOptions(crmCol("customerGroup"), crmLookups, null).map((o) => o.label), ["Chưa có nhóm", "Khách lớn"]);
  assert.deepEqual(cellOptions(crmCol("customerGroup"), crmLookups, "g2").map((o) => o.value), ["", "g1", "g2"]);
  assert.deepEqual(cellOptions(crmCol("stage"), crmLookups, "st1").map((o) => o.value), ["st1", "st2"]);
  assert.deepEqual(parseCellText(crmCol("customerGroup"), "khách LỚN", crmLookups), { ok: true, value: "g1" });
  assert.deepEqual(parseCellText(crmCol("customerGroup"), "", crmLookups), { ok: true, value: null });
  assert.deepEqual(parseCellText(crmCol("customerGroup"), "Nhóm cũ", crmLookups, null), { ok: false, error: NO_SUCH_OPTION });
});

test("EXC-2191: Stage không để trống được, dán tên stage khớp không phân biệt hoa thường", () => {
  assert.deepEqual(parseCellText(crmCol("stage"), "  ", crmLookups, "st1"), { ok: false, error: STAGE_REQUIRED });
  assert.deepEqual(parseCellText(crmCol("stage"), "đã LIÊN hệ", crmLookups, "st1"), { ok: true, value: "st2" });
  assert.deepEqual(parseCellText(crmCol("stage"), "Không có", crmLookups, "st1"), { ok: false, error: NO_SUCH_OPTION });
  assert.ok(isRequiredColumn("stage") && isRequiredColumn("name") && !isRequiredColumn("productLines"));
  assert.equal(stageSaveFailed("Cửa hàng Sao Mai"), "Chưa đổi được stage của Cửa hàng Sao Mai, thử lại");
});

test("EXC-2191 AC5: dán \"A, B\" vào Product line mà B không có → chỉ lưu A, báo B", () => {
  const r = parseCellText(crmCol("productLines"), "Bàn pool, B", crmLookups);
  assert.deepEqual(r, { ok: true, value: "p2", warning: 'Không có Product line "B" — đã bỏ qua' });
  // Nhiều tên, xuống dòng, trùng → bỏ trùng, sắp theo id.
  assert.deepEqual(parseCellText(crmCol("productLines"), "Nỉ\nBảng điểm, nỉ", crmLookups), { ok: true, value: "p1,p3" });
  // Không tên nào khớp → ô lỗi như ô chọn khác.
  assert.deepEqual(parseCellText(crmCol("productLines"), "X, Y", crmLookups), { ok: false, error: 'Không có Product line "X", "Y"' });
  // Trống = xoá hết Product line.
  assert.deepEqual(parseCellText(crmCol("productLines"), "", crmLookups), { ok: true, value: null });
  // Chép ô (Ctrl+C) rồi dán lại ra đúng bộ cũ.
  const copied = displayValue(crmCol("productLines"), "p1,p2", crmLookups);
  assert.deepEqual(parseCellText(crmCol("productLines"), copied, crmLookups), { ok: true, value: "p1,p2" });
});

// ---------- EXC-2195: Link Facebook / Link Google Maps ----------

test("cột Facebook / Google Maps: mặc định ẩn, là ô chữ sửa được", () => {
  for (const key of ["facebookUrl", "googleMapsUrl"]) {
    const def = BUILTIN_CUSTOMER_COLUMNS.find((c) => c.key === key);
    assert.ok(def, key);
    assert.equal(def.defaultVisible, false);
    assert.equal(isWritableSheetColumn(key), true);
    assert.equal(isRequiredColumn(key), false);
  }
  const [fb, gm] = buildSheetColumns(cols("facebookUrl", "googleMapsUrl"), []);
  assert.equal(fb.kind, "text");
  assert.equal(fb.label, "Facebook");
  assert.equal(gm.kind, "text");
  assert.equal(gm.label, "Google Maps");
  assert.equal(cellLockReason(fb, { edit: true, reassign: false, delete: false }), null);
  assert.equal(cellLockReason(fb, { edit: false, reassign: false, delete: false }), SHEET_NO_EDIT);
});

test("ô link: dán facebook.com/abc → lưu https://facebook.com/abc; link sai báo lỗi; trống = xoá (AC1, AC4)", () => {
  const [fb] = buildSheetColumns(cols("facebookUrl"), []);
  assert.deepEqual(parseCellText(fb, " facebook.com/abc ", lookups), { ok: true, value: "https://facebook.com/abc" });
  assert.deepEqual(parseCellText(fb, "facebook .com/abc", lookups), { ok: false, error: "Link không hợp lệ" });
  assert.deepEqual(parseCellText(fb, `https://a.vn/${"x".repeat(500)}`, lookups), { ok: false, error: "Link tối đa 500 ký tự" });
  assert.deepEqual(parseCellText(fb, "", lookups), { ok: true, value: null });
});

test("ô link: giá trị đang lưu và chữ hiện là chính link", () => {
  const [, gm] = buildSheetColumns(cols("facebookUrl", "googleMapsUrl"), []);
  const c: SheetCustomer = { ...customer, googleMapsUrl: "https://maps.app.goo.gl/x" };
  assert.equal(storedValue(c, "googleMapsUrl", {}), "https://maps.app.goo.gl/x");
  assert.equal(storedValue(c, "facebookUrl", {}), null);
  assert.equal(displayValue(gm, "https://maps.app.goo.gl/x", lookups), "https://maps.app.goo.gl/x");
});

// ---------- EXC-2194: Loại liên hệ ----------
const typeCol = buildSheetColumns(cols("contactType"), [])[0];

test("EXC-2194: Loại liên hệ là ô chọn 1 sửa được, không có lựa chọn trống, bắt buộc có giá trị", () => {
  assert.equal(typeCol.kind, "select");
  assert.equal(typeCol.label, "Loại liên hệ");
  assert.ok(isWritableSheetColumn("contactType") && isRequiredColumn("contactType"));
  assert.deepEqual(cellOptions(typeCol, lookups, "CUSTOMER").map((o) => [o.value, o.label]), [["CUSTOMER", "Khách hàng"], ["B2B", "B2B"]]);
  assert.equal(cellLockReason(typeCol, { edit: true, reassign: false, delete: false }), null);
  // AC5: không có quyền sửa khách → ô khoá như các ô khác.
  assert.equal(cellLockReason(typeCol, { edit: false, reassign: false, delete: false }), SHEET_NO_EDIT);
});

test("EXC-2194: giá trị lưu là mã, chữ hiện là nhãn tiếng Việt", () => {
  assert.equal(storedValue({ ...customer, contactType: "B2B" }, "contactType", {}), "B2B");
  assert.equal(storedValue(customer, "contactType", {}), null);
  assert.equal(displayValue(typeCol, "B2B", lookups), "B2B");
  assert.equal(displayValue(typeCol, "CUSTOMER", lookups), "Khách hàng");
});

test("EXC-2194 AC2: dán nhãn hoặc mã (không phân biệt hoa thường / dấu) thì lưu đúng, chữ lạ báo lỗi, xoá ô giữ giá trị cũ", () => {
  assert.deepEqual(parseCellText(typeCol, "B2B", lookups, "CUSTOMER"), { ok: true, value: "B2B" });
  assert.deepEqual(parseCellText(typeCol, "b2b", lookups, "CUSTOMER"), { ok: true, value: "B2B" });
  assert.deepEqual(parseCellText(typeCol, "Khách hàng", lookups, "B2B"), { ok: true, value: "CUSTOMER" });
  assert.deepEqual(parseCellText(typeCol, "  khach   HANG ", lookups, "B2B"), { ok: true, value: "CUSTOMER" });
  assert.deepEqual(parseCellText(typeCol, "customer", lookups, "B2B"), { ok: true, value: "CUSTOMER" });
  assert.deepEqual(parseCellText(typeCol, "Cơ thủ", lookups, "CUSTOMER"), { ok: false, error: CONTACT_TYPE_INVALID });
  assert.deepEqual(parseCellText(typeCol, "abc", lookups, "CUSTOMER"), { ok: false, error: CONTACT_TYPE_INVALID });
  assert.deepEqual(parseCellText(typeCol, "  ", lookups, "B2B"), { ok: true, value: "B2B" });
  assert.deepEqual(parseCellText(typeCol, "", lookups, null), { ok: false, error: CONTACT_TYPE_REQUIRED });
  // Chép ô rồi dán lại ra đúng mã.
  assert.deepEqual(parseCellText(typeCol, displayValue(typeCol, "B2B", lookups), lookups), { ok: true, value: "B2B" });
});

test("EXC-2194 AC3: đổi loại làm khách sang tab kia thì báo tên tab mới; cùng tab không báo", () => {
  assert.equal(contactTypeMoveNotice("CUSTOMER", "B2B"), "Đã chuyển sang tab B2B");
  assert.equal(contactTypeMoveNotice("B2B", "CUSTOMER"), "Đã chuyển sang tab Khách hàng");
  assert.equal(contactTypeMoveNotice(null, "B2B"), "Đã chuyển sang tab B2B");
  assert.equal(contactTypeMoveNotice(null, "CUSTOMER"), null);
  assert.equal(contactTypeMoveNotice("B2B", "B2B"), null);
  assert.equal(contactTypeMoveNotice("B2B", null), null);
  assert.equal(contactTypeMoveNotice("CUSTOMER", "B2B", 5), "Đã chuyển 5 khách sang tab B2B");
});

// ---------- EXC-2219: cột Vị trí (ghim bản đồ) ----------

test("cột Vị trí: ô chọn trên bản đồ, không ghi qua lưu ô của Sheet; người không sửa được khách chỉ xem", () => {
  const def = BUILTIN_CUSTOMER_COLUMNS.find((c) => c.key === "location");
  assert.ok(def);
  assert.equal(def.label, "Vị trí");
  const [loc] = buildSheetColumns(cols("location"), []);
  assert.equal(loc.kind, "location");
  assert.equal(isPickerOnlyColumn(loc), true);
  assert.equal(isPickerOnlyColumn(col("phone")), false);
  // Lưu qua action vị trí của hồ sơ khách (có ghi lịch sử) — không đi qua updateCustomerCells.
  assert.equal(isWritableSheetColumn("location"), false);
  assert.equal(cellLockReason(loc, { edit: true, reassign: false, delete: false }), null);
  assert.equal(cellLockReason(loc, { edit: false, reassign: false, delete: false }), SHEET_NO_EDIT);
  // Gõ / dán chữ vào ô không được đọc thành vị trí.
  assert.deepEqual(parseCellText(loc, "10.77, 106.69", lookups), { ok: false, error: SHEET_LOCATION_HINT });
  assert.equal(storedValue({ ...customer, latitude: 10.77, longitude: 106.69 }, "location", {}), null);
});
