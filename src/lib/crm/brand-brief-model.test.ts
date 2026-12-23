import { test } from "node:test";
import assert from "node:assert/strict";
import type { WorkViewScope } from "@/lib/tasks/work-view-model";
import { SERVER_ERROR_SOURCES } from "@/i18n/server-error-sources";
import {
  BRIEF_FIELDS,
  BRIEF_MSG,
  coverAgency,
  readableTextColor,
  BRIEF_REQUIRED_CODES,
  BRIEF_REQUIRED_TOTAL,
  BRIEF_STATUSES,
  BRIEF_STORED_CODES,
  EMPTY_BRIEF,
  appliedTheme,
  appliedThemeColor,
  briefCan,
  briefIssueMessage,
  briefMonths,
  briefStatusAfterSave,
  channelRowsForForm,
  channelTotals,
  dominantColor,
  isHexColor,
  missingRequired,
  parseBriefInput,
  readStoredBrief,
  sendsDiscount,
  showThemeSection,
  type BriefParseContext,
  type CatalogFact,
} from "@/lib/crm/brand-brief-model";

const limited = (...groups: ("ceo" | "manager" | "staff" | "finance" | "people")[]): WorkViewScope => ({
  kind: "limited",
  userId: "u1",
  groups,
  clientTeamIds: [],
  internalTeamIds: [],
  ownTeamId: null,
});

const CATALOG: CatalogFact[] = [
  { id: "s1", unit: "tháng", active: true, isExternal: true },
  { id: "s2", unit: "%", active: true, isExternal: true },
  { id: "s3", unit: "gói", active: false, isExternal: true },
  { id: "s4", unit: "gói", active: true, isExternal: false },
];

const ctx = (over: Partial<BriefParseContext> = {}): BriefParseContext => ({
  profile: { name: "Nhãn A", industry: "Mẹ & bé" },
  catalog: new Map(CATALOG.map((c) => [c.id, c])),
  current: new Map(),
  canDiscount: true,
  logoAllowed: (url) => url.startsWith("https://r2.example/brand-briefs/b1-"),
  ...over,
});

const FULL_FIELDS = {
  A04: "Sữa bột cho bé",
  A05: "KHACH_OGS",
  A07: "QUOTE_DECK",
  A08: "VI",
  A09: "2027-01-10",
  B01: "Bối cảnh",
  B02: "Mục tiêu",
  B03: 5_000_000_000,
  B04: "2027-01-01",
  B05: "2027-06-30",
  D01: "Hiện trạng",
  G02: "NO",
  G04: "UNKNOWN",
};

const ok = (r: ReturnType<typeof parseBriefInput>) => {
  assert.ok(r.ok, r.ok ? "" : JSON.stringify(r.issues));
  return r.value;
};
const issues = (r: ReturnType<typeof parseBriefInput>) => (r.ok ? [] : r.issues.map((i) => `${i.path}:${i.code}`));

test("35 mã A01…H03, 15 ô bắt buộc (13 ô nhập + A01, A03), 31 mã lưu", () => {
  assert.equal(BRIEF_FIELDS.length, 35);
  assert.equal(new Set(BRIEF_FIELDS.map((d) => d.code)).size, 35);
  assert.equal(BRIEF_FIELDS[0].code, "A01");
  assert.equal(BRIEF_FIELDS[34].code, "H03");
  assert.equal(BRIEF_REQUIRED_TOTAL, 15);
  assert.deepEqual(
    BRIEF_FIELDS.filter((d) => d.required).map((d) => d.code).sort(),
    [...BRIEF_REQUIRED_CODES].sort(),
    "cờ required khớp hằng dùng chung",
  );
  assert.equal(BRIEF_STORED_CODES.length, 31);
  for (const c of ["A01", "A03", "A06", "B06"]) assert.ok(!BRIEF_STORED_CODES.includes(c), c);
  assert.deepEqual([...BRIEF_STATUSES], ["DANG_DIEN", "DU_THONG_TIN", "AGENT_DANG_SOAN", "DA_CO_DRAFT"]);
});

test("đếm ô bắt buộc: nhãn chưa có brief = 15 trừ ô hồ sơ đã có; hồ sơ thiếu tên / ngành vẫn tính", () => {
  assert.equal(missingRequired({}, { name: "A", industry: "B" }).length, 13);
  assert.equal(missingRequired({}, { name: "A", industry: null }).length, 14);
  assert.equal(missingRequired({}, { name: " ", industry: "" }).length, 15);
  assert.deepEqual(missingRequired(FULL_FIELDS, { name: "A", industry: "B" }), []);
  assert.deepEqual(missingRequired({ ...FULL_FIELDS, B03: undefined }, { name: "A", industry: "B" }), ["B03"]);
  assert.deepEqual(missingRequired({ ...FULL_FIELDS, B03: 0 }, { name: "A", industry: "B" }), [], "0 ₫ vẫn là đã nhập");
});

test("trạng thái: đủ ô → Đủ thông tin, xoá 1 ô → Đang điền; giữ trạng thái OGS-200 khi vẫn đủ", () => {
  assert.equal(briefStatusAfterSave(null, 3), "DANG_DIEN");
  assert.equal(briefStatusAfterSave(null, 0), "DU_THONG_TIN");
  assert.equal(briefStatusAfterSave("DU_THONG_TIN", 1), "DANG_DIEN");
  assert.equal(briefStatusAfterSave("DANG_DIEN", 0), "DU_THONG_TIN");
  assert.equal(briefStatusAfterSave("DA_CO_DRAFT", 0), "DA_CO_DRAFT");
  assert.equal(briefStatusAfterSave("AGENT_DANG_SOAN", 2), "DANG_DIEN");
});

test("B06: tháng dương lịch, tính cả tháng đầu và cuối; trống / ngược → null", () => {
  assert.equal(briefMonths("2027-01-01", "2027-06-30"), 6);
  assert.equal(briefMonths("2027-01-31", "2027-01-01"), null);
  assert.equal(briefMonths("2026-11-15", "2027-02-01"), 4);
  assert.equal(briefMonths("2027-03-10", "2027-03-10"), 1);
  assert.equal(briefMonths(undefined, "2027-01-01"), null);
  assert.equal(briefMonths("2027-02-30", "2027-03-01"), null, "ngày không có thật");
});

test("quyền theo 5 vai: CEO / Manager sửa + Discount, Staff sửa không Discount, Finance / People không gì", () => {
  assert.deepEqual(briefCan({ kind: "all" }), { edit: true, discount: true }, "CEO / Admin");
  assert.deepEqual(briefCan(limited("ceo")), { edit: true, discount: true });
  assert.deepEqual(briefCan(limited("manager")), { edit: true, discount: true });
  assert.deepEqual(briefCan(limited("staff")), { edit: true, discount: false });
  assert.deepEqual(briefCan(limited("finance")), { edit: false, discount: false });
  assert.deepEqual(briefCan(limited("people")), { edit: false, discount: false });
  assert.deepEqual(briefCan(limited("finance", "staff")), { edit: true, discount: false }, "nhiều vai → hợp quyền");
  assert.deepEqual(briefCan(undefined), { edit: false, discount: false });
});

test("mã màu #RRGGBB", () => {
  assert.ok(isHexColor("#0A14F0"));
  assert.ok(isHexColor("#abcdef"));
  for (const v of ["#12G", "#12345", "0A14F0", "#0A14F0 ", "#GGGGGG", "", null]) assert.ok(!isHexColor(v), String(v));
});

test("lưu bản nháp: thiếu ô bắt buộc vẫn hợp lệ; ô trống bị bỏ; mã chỉ đọc bị bỏ qua; mã lạ → lỗi", () => {
  const v = ok(parseBriefInput({ fields: { A04: "  Sữa  ", A02: "", A01: "Tên khác", B06: 9 } }, EMPTY_BRIEF, ctx()));
  assert.deepEqual(v.fields, { A04: "Sữa" });
  assert.deepEqual(issues(parseBriefInput({ fields: { Z99: "x" } }, EMPTY_BRIEF, ctx())), ["fields.Z99:unknownField"]);
  assert.deepEqual(issues(parseBriefInput({ other: 1 }, EMPTY_BRIEF, ctx())), ["other:unknownField"]);
});

test("kiểm từng mã: chọn sai, ngày sai, số âm, link sai, B05 trước B04", () => {
  const bad = parseBriefInput(
    { fields: { A05: "PMAX", A09: "10/01/2027", B03: -1, B07: 1.5, C03: "ftp://x", B04: "2027-06-01", B05: "2027-01-01" } },
    EMPTY_BRIEF,
    ctx(),
  );
  assert.deepEqual(issues(bad).sort(), [
    "fields.A05:fieldInvalid",
    "fields.A09:fieldInvalid",
    "fields.B03:fieldInvalid",
    "fields.B05:endBeforeStart",
    "fields.B07:fieldInvalid",
    "fields.C03:fieldInvalid",
  ]);
  assert.equal(briefIssueMessage({ path: "fields.A05", code: "fieldInvalid" }), "Ô A05 không hợp lệ — kiểm lại giá trị");
});

test("G03 chỉ giữ khi G02 = Có", () => {
  assert.equal(ok(parseBriefInput({ fields: { G02: "YES", G03: 20 } }, EMPTY_BRIEF, ctx())).fields.G03, 20);
  assert.equal(ok(parseBriefInput({ fields: { G02: "NO", G03: 20 } }, EMPTY_BRIEF, ctx())).fields.G03, undefined);
  assert.equal(ok(parseBriefInput({ fields: { G03: 20 } }, EMPTY_BRIEF, ctx())).fields.G03, undefined);
});

test("PUT thiếu khoá cấp 1 → giữ phần đang lưu", () => {
  const stored = { ...EMPTY_BRIEF, fields: { A04: "Cũ" }, competitors: [{ name: "X" }] };
  const v = ok(parseBriefInput({ theme: { mode: "OGS" } }, stored, ctx()));
  assert.deepEqual(v.fields, { A04: "Cũ" });
  assert.deepEqual(v.competitors, [{ name: "X" }]);
  assert.deepEqual(v.theme, { mode: "OGS" });
});

test("Kênh: tối đa 4 kênh tự đặt tên, kênh cố định không trùng, dòng tự đặt cần tên, dòng trống bị bỏ", () => {
  const custom = (name: string) => ({ key: "CUSTOM", name });
  assert.ok(parseBriefInput({ channels: [custom("A"), custom("B"), custom("C"), custom("D")] }, EMPTY_BRIEF, ctx()).ok);
  assert.deepEqual(issues(parseBriefInput({ channels: [custom("A"), custom("B"), custom("C"), custom("D"), custom("E")] }, EMPTY_BRIEF, ctx())), [
    "channels:tooManyCustomChannels",
  ]);
  assert.deepEqual(issues(parseBriefInput({ channels: [{ key: "SHOPEE" }, { key: "SHOPEE" }] }, EMPTY_BRIEF, ctx())), ["channels.1:channelDuplicate"]);
  assert.deepEqual(issues(parseBriefInput({ channels: [{ key: "CUSTOM", shops: 2 }] }, EMPTY_BRIEF, ctx())), ["channels.0.name:channelNameRequired"]);
  assert.deepEqual(issues(parseBriefInput({ channels: [{ key: "SHOPEE", price: 1 }] }, EMPTY_BRIEF, ctx())), ["channels.0:channelsInvalid"], "cột lạ");
  const v = ok(parseBriefInput({ channels: [{ key: "CUSTOM", name: "" }, custom("Tiki"), { key: "LAZADA", include: "YES", shops: 2 }, { key: "SHOPEE", name: "x" }] }, EMPTY_BRIEF, ctx()));
  assert.deepEqual(v.channels, [{ key: "SHOPEE" }, { key: "LAZADA", include: "YES", shops: 2 }, { key: "CUSTOM", name: "Tiki" }], "sắp lại, bỏ tên ở kênh cố định");
});

test("dòng Tổng cộng: đếm kênh Đưa vào đề xuất = Có, cộng cột số", () => {
  const t = channelTotals([
    { key: "SHOPEE", include: "YES", shops: 2, nmv: 100, ads: 10 },
    { key: "LAZADA", include: "NO", shops: 1, nmv: 50 },
    { key: "CUSTOM", name: "Tiki", include: "YES", target_nmv: 30 },
  ]);
  assert.equal(t.included, 2);
  assert.deepEqual(t.sums, { shops: 3, nmv: 150, ads: 10, skus: 0, data_months: 0, target_nmv: 30 });
  const rows = channelRowsForForm([{ key: "CUSTOM", name: "Tiki" }, { key: "ZALO", shops: 1 }]);
  assert.deepEqual(rows.map((r) => r.key), ["SHOPEE", "TIKTOK_SHOP", "LAZADA", "WEBSITE", "FACEBOOK", "ZALO", "CUSTOM"]);
  assert.equal(rows[5].shops, 1);
});

test("Đối thủ: 9 dòng bị từ chối, dòng trống bị bỏ, dòng có dữ liệu cần tên", () => {
  const row = { name: "Đối thủ" };
  assert.ok(parseBriefInput({ competitors: Array(8).fill(row) }, EMPTY_BRIEF, ctx()).ok);
  assert.deepEqual(issues(parseBriefInput({ competitors: Array(9).fill(row) }, EMPTY_BRIEF, ctx())), ["competitors:tooManyCompetitors"]);
  assert.deepEqual(issues(parseBriefInput({ competitors: [{ nmv: 10 }] }, EMPTY_BRIEF, ctx())), ["competitors.0.name:competitorNameRequired"]);
  assert.deepEqual(issues(parseBriefInput({ competitors: [{ name: "A", channel: "TIKI" }] }, EMPTY_BRIEF, ctx())), ["competitors.0:competitorsInvalid"]);
  assert.deepEqual(ok(parseBriefInput({ competitors: [{}, { name: "A", channel: "MULTI", price_range: "150.000–300.000" }] }, EMPTY_BRIEF, ctx())).competitors, [
    { name: "A", channel: "MULTI", price_range: "150.000–300.000" },
  ]);
});

test("Theme theo Brand: cần Tên concept + Màu chính đúng #RRGGBB; logo chỉ nhận file của Nhãn", () => {
  assert.deepEqual(issues(parseBriefInput({ theme: { mode: "BRAND", concept_name: "Mùa hè", primary: "#12G" } }, EMPTY_BRIEF, ctx())), ["theme.primary:colorInvalid"]);
  assert.deepEqual(issues(parseBriefInput({ theme: { mode: "BRAND", concept_name: "Mùa hè", primary: "" } }, EMPTY_BRIEF, ctx())), ["theme.primary:primaryRequired"]);
  assert.deepEqual(issues(parseBriefInput({ theme: { mode: "BRAND", primary: "#112233" } }, EMPTY_BRIEF, ctx())), ["theme.concept_name:conceptRequired"]);
  assert.deepEqual(issues(parseBriefInput({ theme: { mode: "OGS", secondary: "red" } }, EMPTY_BRIEF, ctx())), ["theme.secondary:colorInvalid"]);
  assert.deepEqual(issues(parseBriefInput({ theme: { mode: "BRAND", concept_name: "A", primary: "#112233", logo_url: "https://evil.example/x.png" } }, EMPTY_BRIEF, ctx())), [
    "theme.logo_url:logoInvalid",
  ]);
  const v = ok(parseBriefInput({ theme: { mode: "BRAND", concept_name: "A", primary: "#aabbcc", logo_url: "https://r2.example/brand-briefs/b1-1-logo.png" } }, EMPTY_BRIEF, ctx()));
  assert.deepEqual(v.theme, { mode: "BRAND", concept_name: "A", primary: "#AABBCC", logo_url: "https://r2.example/brand-briefs/b1-1-logo.png" });
  assert.deepEqual(ok(parseBriefInput({ theme: {} }, EMPTY_BRIEF, ctx())).theme, { mode: "AUTO" }, "mặc định Theo khung báo giá");
});

test("theme đang áp dụng theo khung báo giá; phần theme ẩn khi Chỉ báo giá", () => {
  assert.equal(appliedTheme("GUI_PMAX", "AUTO"), "PMAX");
  assert.equal(appliedTheme("KHACH_QUA_PMAX", "AUTO"), "PMAX");
  assert.equal(appliedTheme("KHACH_OGS", "AUTO"), "OGS");
  assert.equal(appliedTheme(undefined, "AUTO"), null);
  assert.equal(appliedTheme("KHACH_OGS", "PMAX"), "PMAX");
  assert.equal(appliedThemeColor("PMAX", { mode: "AUTO" }), "#0A14F0");
  assert.equal(appliedThemeColor("OGS", { mode: "AUTO" }), "#377301");
  assert.equal(appliedThemeColor("BRAND", { mode: "BRAND", primary: "#abcdef" }), "#ABCDEF");
  assert.equal(showThemeSection("QUOTE_ONLY"), false);
  assert.equal(showThemeSection("DECK_ONLY"), true);
  assert.equal(showThemeSection(undefined), true);
});

test("Dịch vụ: chỉ dịch vụ đang dùng + External; dòng % không có số lượng; Số tháng mặc định = B06", () => {
  const body = {
    fields: { B04: "2027-01-01", B05: "2027-06-30" },
    services: [
      { service_id: "s1", qty_per_month: 4, months: null, discount_pct: 10, note: "Ghi chú" },
      { service_id: "s2", qty_per_month: 3, months: 3 },
    ],
  };
  const v = ok(parseBriefInput(body, EMPTY_BRIEF, ctx()));
  assert.deepEqual(v.services, [
    { service_id: "s1", qty_per_month: 4, months: 6, discount_pct: 10, note: "Ghi chú" },
    { service_id: "s2", qty_per_month: null, months: 3, discount_pct: null, note: null },
  ]);
  assert.deepEqual(issues(parseBriefInput({ services: [{ service_id: "s3" }] }, EMPTY_BRIEF, ctx())), ["services.s3:serviceUnknown"], "đã tắt");
  assert.deepEqual(issues(parseBriefInput({ services: [{ service_id: "s4" }] }, EMPTY_BRIEF, ctx())), ["services.s4:serviceUnknown"], "không External");
  assert.deepEqual(issues(parseBriefInput({ services: [{ service_id: "zz" }] }, EMPTY_BRIEF, ctx())), ["services.zz:serviceUnknown"]);
  assert.deepEqual(issues(parseBriefInput({ services: [{ service_id: "s1" }, { service_id: "s1" }] }, EMPTY_BRIEF, ctx())), ["services.s1:serviceDuplicate"]);
  assert.deepEqual(issues(parseBriefInput({ services: [{ service_id: "s1", discount_pct: 120 }] }, EMPTY_BRIEF, ctx())), ["services.s1:servicesInvalid"]);
  assert.deepEqual(issues(parseBriefInput({ services: [{ service_id: "s1", price: 1 }] }, EMPTY_BRIEF, ctx())), ["services.s1:servicesInvalid"], "không nhận trường giá");
  // B06 trống → Số tháng để người tự nhập.
  assert.equal(ok(parseBriefInput({ services: [{ service_id: "s1" }] }, EMPTY_BRIEF, ctx())).services[0].months, null);
});

test("Dịch vụ đã chọn rồi bị tắt vẫn giữ được; Staff lưu thì giữ Discount cũ", () => {
  const current = new Map([["s3", { discountPct: 15 }]]);
  const v = ok(parseBriefInput({ services: [{ service_id: "s3", qty_per_month: 1 }] }, EMPTY_BRIEF, ctx({ current, canDiscount: false })));
  assert.deepEqual(v.services[0], { service_id: "s3", qty_per_month: 1, months: null, discount_pct: 15, note: null });
});

test("sendsDiscount: có khoá discount_pct (kể cả null) → người không có quyền bị 403", () => {
  assert.equal(sendsDiscount({ services: [{ service_id: "s1" }] }), false);
  assert.equal(sendsDiscount({ services: [{ service_id: "s1", discount_pct: 5 }] }), true);
  assert.equal(sendsDiscount({ services: [{ service_id: "s1", discount_pct: null }] }), true);
  assert.equal(sendsDiscount({ fields: {} }), false);
});

test("đọc jsonb đã lưu: bỏ giá trị sai dạng, không ném lỗi", () => {
  const v = readStoredBrief({
    fields: { A04: "x", A05: "SAI", A01: "bỏ", B03: "nhiều" },
    channels: [{ key: "SHOPEE", shops: 1 }, { key: "XX" }],
    competitors: "hỏng",
    theme: { mode: "BRAND", primary: "#112233", concept_name: "A" },
    services: [],
  });
  assert.deepEqual(v.fields, { A04: "x" });
  assert.deepEqual(v.channels, [{ key: "SHOPEE", shops: 1 }]);
  assert.deepEqual(v.competitors, []);
  assert.deepEqual(v.theme, { mode: "BRAND", primary: "#112233", concept_name: "A" });
  assert.deepEqual(readStoredBrief({ fields: null, channels: null, competitors: null, theme: "x", services: [] }).theme, { mode: "AUTO" });
});

test("bìa xem trước: chữ tương phản với nền, dấu PMAX / OGS theo khung báo giá", () => {
  assert.equal(readableTextColor("#0A14F0"), "#FFFFFF");
  assert.equal(readableTextColor("#377301"), "#FFFFFF");
  assert.equal(readableTextColor("#FFE600"), "#111827");
  assert.equal(readableTextColor("#12G"), "#FFFFFF");
  assert.equal(coverAgency("GUI_PMAX"), "PMAX");
  assert.equal(coverAgency("KHACH_QUA_PMAX"), "PMAX");
  assert.equal(coverAgency("KHACH_OGS"), "OGS");
  assert.equal(coverAgency(undefined), "OGS");
});

test("mọi câu lỗi brief có trong bảng dịch serverErrors", () => {
  const sources = new Set(Object.values(SERVER_ERROR_SOURCES));
  for (const [k, v] of Object.entries(BRIEF_MSG)) assert.ok(sources.has(v), `${k}: "${v}"`);
});

test("dominantColor: lấy màu thương hiệu, bỏ nền trắng / trong suốt", () => {
  const px = (r: number, g: number, b: number, a = 255) => [r, g, b, a];
  const img = [...Array(10).fill(px(255, 255, 255)).flat(), ...Array(4).fill(px(10, 20, 240)).flat(), ...Array(20).fill(px(0, 0, 0, 0)).flat()];
  assert.equal(dominantColor(img), "#0A14F0");
  assert.equal(dominantColor([...px(250, 250, 250), ...px(250, 250, 250)]), "#FAFAFA", "toàn trắng vẫn ra màu");
  assert.equal(dominantColor(px(1, 2, 3, 0)), null);
});
