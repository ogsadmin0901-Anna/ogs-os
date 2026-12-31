import { test } from "node:test";
import assert from "node:assert/strict";
import type { WorkingLinkRow } from "@/lib/crm/customer-working-link-model";
import { isRequiredWorkingLinkColumn, parseWorkingLinkInput, readCell, workingLinkErrors } from "@/lib/crm/customer-working-link-model";
import { defaultWorkingFileColumns } from "./working-file-model";
import {
  DEFAULT_FIN_FILE_QUERY,
  FIN_BRAND_COLUMN_ID,
  FIN_CSV_HEADER,
  FIN_DEFAULT_COLUMN_IDS,
  FIN_TYPE_OTHER_ID,
  cleanFinColumnPref,
  filterFinFiles,
  finBrandColumn,
  finBrandLabel,
  finBrandLabels,
  finBrandSelectOptions,
  finColumns,
  finCreatedDay,
  finDuplicateNames,
  finFilesCsvMatrix,
  finLinkLabel,
  finOrderedColumns,
  finRowBrandId,
  finRowSource,
  finRowStatus,
  finTypeColumn,
  finTypeOfGroup,
  finTypeOptionId,
  finTypeTone,
  finVisibleColumns,
  isFinFileFiltered,
  parseFinColumnPref,
  parseFinFileQuery,
} from "./fin-working-file-model";

// OGS-396 — tab Working File của Tài chính (FIN Studio V4): cột Type, 6 cột mặc định, bật / tắt cột theo người, lọc, trùng URL, CSV.

/** Cột khu Tài chính sau khi chạy file SQL: 6 cột OGS-302 (có Nhóm) + Type + Brand (OGS-431) + 1 cột CEO tự thêm. */
const COLUMNS = [
  ...defaultWorkingFileColumns("finance"),
  finTypeColumn(),
  finBrandColumn(),
  { id: "c_note", key: null, name: "Ghi chú", type: "TEXT" as const, position: 6, hidden: false, options: [] },
].sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : 1));

let seq = 0;
function link(
  p: Partial<WorkingLinkRow> & { type?: string; source?: "internal" | "external"; status?: "active" | "closed"; brand?: string } = {},
): WorkingLinkRow {
  seq += 1;
  const cells: WorkingLinkRow["cells"] = { ...(p.cells ?? {}) };
  if (p.type) cells.wfc_fin_type = p.type;
  if (p.brand) cells.wfc_fin_brand = p.brand;
  if (p.source) cells.wfc_fin_source = p.source === "internal" ? "wfo_fin_src_internal" : "wfo_fin_src_external";
  cells.wfc_fin_status = p.status === "closed" ? "wfo_fin_st_closed" : "wfo_fin_st_active";
  return {
    id: p.id ?? `f${seq}`,
    name: p.name ?? `File ${seq}`,
    url: p.url ?? `https://drive.google.com/file/d/${seq}`,
    cells,
    createdByName: p.createdByName ?? "Thu Trang",
    createdAt: p.createdAt ?? "2026-12-29T03:00:00.000Z",
    canEdit: true,
    canDelete: true,
  };
}

test("mục 6: cột Type bắt buộc, 8 lựa chọn đúng spec, Nhóm cũ → Type (Thuế→Tax, Hợp đồng→Contract, Hóa đơn→Invoice, Ngân hàng→Bank, còn lại→Other)", () => {
  const col = finTypeColumn();
  assert.equal(col.key, "type");
  assert.deepEqual(
    col.options.map((o) => o.name),
    ["Financial Planning", "Finance SOP", "Contract", "Tax", "Report", "Invoice", "Bank", "Other"],
  );
  assert.equal(isRequiredWorkingLinkColumn(col), true);
  assert.equal(finTypeOfGroup("wfo_fin_grp_tax"), finTypeOptionId("tax"));
  assert.equal(finTypeOfGroup("wfo_fin_grp_contract"), finTypeOptionId("contract"));
  assert.equal(finTypeOfGroup("wfo_fin_grp_invoice"), finTypeOptionId("invoice"));
  assert.equal(finTypeOfGroup("wfo_fin_grp_bank"), finTypeOptionId("bank"));
  assert.equal(finTypeOfGroup(undefined), FIN_TYPE_OTHER_ID);
  assert.equal(finTypeOfGroup("o_tu_them"), FIN_TYPE_OTHER_ID);
  assert.equal(finTypeTone(finTypeOptionId("tax")), "type-tax");
  assert.equal(finTypeTone(FIN_TYPE_OTHER_ID), "");
});

test("Link mới thiếu Type bị từ chối; sửa link giữ ô Nhóm cũ (không có trong form) và ID / ngày tạo không đổi ở tầng dữ liệu", () => {
  const cols = finColumns(COLUMNS);
  const missing = parseWorkingLinkInput(cols, { wfc_fin_name: "Tờ khai thuế", wfc_fin_url: "https://docs.google.com/spreadsheets/d/1" });
  assert.ok("error" in missing && missing.error.startsWith("Type:"));
  const ok = parseWorkingLinkInput(cols, { wfc_fin_name: "Tờ khai", wfc_fin_url: "https://a.com/x", wfc_fin_type: FIN_TYPE_OTHER_ID });
  assert.ok("value" in ok);
  // Sửa: form FIN không có ô Nhóm → giữ giá trị Nhóm đang lưu (đủ cột của khu ở máy chủ).
  const edit = parseWorkingLinkInput(COLUMNS, { wfc_fin_name: "Tờ khai mới", wfc_fin_type: finTypeOptionId("tax") }, {
    name: "Tờ khai",
    url: "https://a.com/x",
    values: { wfc_fin_group: "wfo_fin_grp_tax", wfc_fin_type: FIN_TYPE_OTHER_ID },
  });
  assert.ok("value" in edit);
  if ("value" in edit) {
    assert.equal(edit.value.values.wfc_fin_group, "wfo_fin_grp_tax");
    assert.equal(edit.value.values.wfc_fin_type, finTypeOptionId("tax"));
    assert.equal(edit.value.url, "https://a.com/x");
  }
});

test("OGS-431 AC2: bản FIN bỏ cột Nhóm; 7 cột mặc định đúng thứ tự Name · Brand · URL · Type · Source · Status · Created (tiêu đề Created date)", () => {
  assert.equal(finColumns(COLUMNS).some((c) => c.key === "group"), false);
  // Tên cột Created lưu DB vẫn là "Created time" (dùng chung /hr/files) — bảng FIN hiện tiêu đề cotCreated = "Created date".
  assert.deepEqual(
    finVisibleColumns(COLUMNS, null).map((c) => c.name),
    ["Name", "Brand", "URL", "Type", "Source", "Status", "Created time"],
  );
  assert.deepEqual(
    finVisibleColumns(COLUMNS, null).map((c) => c.type),
    ["TEXT", "BRAND", "URL", "SELECT", "SELECT", "SELECT", "CREATED_TIME"],
  );
  assert.deepEqual(finOrderedColumns(COLUMNS).at(-1)?.id, "c_note");
});

test("AC5: bật / tắt cột theo người — đã lưu thì đúng các cột đã bật (Name luôn hiện, cột tự thêm mặc định tắt); Khôi phục = 7 cột", () => {
  assert.deepEqual(
    finVisibleColumns(COLUMNS, ["wfc_fin_url", "c_note"]).map((c) => c.id),
    ["wfc_fin_name", "wfc_fin_url", "c_note"],
  );
  assert.equal(finVisibleColumns(COLUMNS, null).some((c) => c.id === "c_note"), false);
  assert.deepEqual(finVisibleColumns(COLUMNS, null).map((c) => c.id), [...FIN_DEFAULT_COLUMN_IDS]);
  // Lưu: chỉ nhận id cột của bản FIN (không nhận Nhóm, id lạ).
  assert.deepEqual(cleanFinColumnPref(["wfc_fin_url", "wfc_fin_url", "c_note"], COLUMNS), ["wfc_fin_url", "c_note"]);
  assert.equal(cleanFinColumnPref(["wfc_fin_group"], COLUMNS), null);
  assert.equal(cleanFinColumnPref(["x y"], COLUMNS), null);
  assert.equal(cleanFinColumnPref("wfc_fin_url", COLUMNS), null);
  assert.deepEqual(parseFinColumnPref(["wfc_fin_url", 3, "bad id!"]), ["wfc_fin_url"]);
  assert.equal(parseFinColumnPref({}), null);
  // OGS-431: lựa chọn cũ (6 cột OGS-396) + Brand do file SQL thêm → đủ 7 cột đúng thứ tự, cột đã tắt vẫn tắt.
  const old6 = ["wfc_fin_name", "wfc_fin_url", "wfc_fin_type", "wfc_fin_source", "wfc_fin_status", "wfc_fin_created"];
  assert.deepEqual(finVisibleColumns(COLUMNS, [...old6, FIN_BRAND_COLUMN_ID]).map((c) => c.id), [...FIN_DEFAULT_COLUMN_IDS]);
  assert.deepEqual(
    finVisibleColumns(COLUMNS, ["wfc_fin_url", "c_note", FIN_BRAND_COLUMN_ID]).map((c) => c.id),
    ["wfc_fin_name", FIN_BRAND_COLUMN_ID, "wfc_fin_url", "c_note"],
  );
});

test("AC4: lọc Type / Source / Status (mặc định Active) + ô tìm không dấu; X/Y đúng", () => {
  const rows = [
    link({ name: "Tờ khai thuế GTGT", type: finTypeOptionId("tax"), source: "internal" }),
    link({ name: "Hợp đồng Collagen", type: finTypeOptionId("contract"), source: "external" }),
    link({ name: "Sao kê cũ", type: finTypeOptionId("bank"), status: "closed" }),
  ];
  const names = (q: Partial<typeof DEFAULT_FIN_FILE_QUERY>) => filterFinFiles(rows, { ...DEFAULT_FIN_FILE_QUERY, ...q }, COLUMNS).map((r) => r.name);
  assert.deepEqual(names({}), ["Tờ khai thuế GTGT", "Hợp đồng Collagen"]);
  assert.deepEqual(names({ status: "all" }).length, 3);
  assert.deepEqual(names({ status: "closed" }), ["Sao kê cũ"]);
  assert.deepEqual(names({ type: finTypeOptionId("tax") }), ["Tờ khai thuế GTGT"]);
  assert.deepEqual(names({ source: "external" }), ["Hợp đồng Collagen"]);
  assert.deepEqual(names({ q: "to khai" }), ["Tờ khai thuế GTGT"]);
  assert.deepEqual(names({ q: "contract" }), ["Hợp đồng Collagen"]);
  assert.equal(isFinFileFiltered(DEFAULT_FIN_FILE_QUERY), false);
  assert.deepEqual(parseFinFileQuery({ status: "x", source: "internal", type: "bad id!", q: "  a " }), {
    q: "a",
    brand: "all",
    type: "all",
    source: "internal",
    status: "active",
  });
  assert.equal(finRowSource(rows[0], COLUMNS)?.kind, "internal");
  assert.equal(finRowStatus(rows[2], COLUMNS)?.kind, "closed");
});

test("AC4: nhãn URL Drive / Sheet / Doc / Slides / Link", () => {
  assert.equal(finLinkLabel("https://drive.google.com/drive/folders/abc").label, "Drive");
  assert.equal(finLinkLabel("https://docs.google.com/spreadsheets/d/1").label, "Sheet");
  assert.equal(finLinkLabel("https://docs.google.com/document/d/1").label, "Doc");
  assert.equal(finLinkLabel("https://docs.google.com/presentation/d/1").label, "Slides");
  assert.equal(finLinkLabel("https://example.com/a.pdf").label, "Link");
  assert.equal(finLinkLabel("không phải link").label, "Link");
});

test("mục 9: URL trùng → cảnh báo tên dòng khác (bỏ chính dòng đang sửa), không phân biệt hoa thường tên miền / dấu / cuối", () => {
  const rows = [link({ id: "a", name: "Sao kê", url: "https://Drive.google.com/x/" }), link({ id: "b", name: "Khác", url: "https://a.com/y" })];
  assert.deepEqual(finDuplicateNames("https://drive.google.com/x", rows, null), ["Sao kê"]);
  assert.deepEqual(finDuplicateNames("https://drive.google.com/x", rows, "a"), []);
  assert.deepEqual(finDuplicateNames("không phải link", rows, null), []);
});

const BRANDS = [
  { id: "b_col", name: "Collagen", customerName: "Adiva", archived: false },
  { id: "b_old", name: "Cũ", customerName: "Adiva", archived: true },
  { id: "b_ana", name: "Anana", customerName: "Pmax", archived: false },
];

test("OGS-431 AC3: Xuất CSV: tiêu đề 8 cột (Brand, Created date — không còn Created time), URL đầy đủ, Brand = «Brand · Khách», chỉ ngày giờ VN", () => {
  const m = finFilesCsvMatrix(
    [
      link({ name: "Tờ khai", url: "https://a.com/x", type: finTypeOptionId("tax"), source: "internal", createdAt: "2026-12-29T17:30:00.000Z", brand: "b_col" }),
      link({ name: "Cũ", url: "https://a.com/y", createdAt: "2026-12-29T03:00:00.000Z" }),
      link({ name: "Brand đã ẩn", brand: "b_old", createdAt: "2026-12-29T03:00:00.000Z" }),
      link({ name: "Brand mất", brand: "b_gone", createdAt: "2026-12-29T03:00:00.000Z" }),
    ],
    COLUMNS,
    finBrandLabels(BRANDS),
  );
  assert.deepEqual(m[0], ["Name", "Brand", "URL", "Type", "Source", "Status", "Created date", "Created by"]);
  assert.deepEqual(m[0], [...FIN_CSV_HEADER]);
  assert.ok(!(m[0] as string[]).includes("Created time"));
  assert.deepEqual(m[1], ["Tờ khai", "Collagen · Adiva", "https://a.com/x", "Tax", "Internal", "Active", "30/12/2026", "Thu Trang"]);
  assert.equal(m[2][1], "");
  assert.equal(m[3][1], "Cũ · Adiva");
  assert.equal(m[4][1], "");
  assert.equal(finCreatedDay("2026-12-31T16:59:00.000Z"), "31/12/2026");
  assert.equal(finCreatedDay("2026-12-31T17:00:00.000Z"), "01/01/2027");
});

test("OGS-431: cột Brand — không bắt buộc, lưu id Brand, lọc theo Brand / Chưa gắn Brand, danh sách chọn bỏ Brand đã ẩn (trừ Brand link đang gắn)", () => {
  const brandCol = finBrandColumn();
  assert.equal(brandCol.id, FIN_BRAND_COLUMN_ID);
  assert.equal(isRequiredWorkingLinkColumn(brandCol), false);
  assert.equal(readCell(brandCol, "b_col"), "b_col");
  assert.equal(readCell(brandCol, "bad id!"), null);
  assert.equal(readCell(brandCol, 3), null);
  const cols = finColumns(COLUMNS);
  const base = { wfc_fin_name: "Tờ khai", wfc_fin_url: "https://a.com/x", wfc_fin_type: FIN_TYPE_OTHER_ID };
  const empty = parseWorkingLinkInput(cols, { ...base, wfc_fin_brand: "" });
  assert.ok("value" in empty && !("wfc_fin_brand" in empty.value.values));
  const picked = parseWorkingLinkInput(cols, { ...base, wfc_fin_brand: "b_col" });
  assert.ok("value" in picked && picked.value.values.wfc_fin_brand === "b_col");
  assert.deepEqual(workingLinkErrors(cols, { ...base, wfc_fin_brand: "x y" }), { wfc_fin_brand: "select" });
  // Sửa ô khác: Brand đang gắn giữ nguyên.
  const edit = parseWorkingLinkInput(COLUMNS, { wfc_fin_name: "Mới" }, { name: "Cũ", url: "https://a.com/x", values: { wfc_fin_type: FIN_TYPE_OTHER_ID, wfc_fin_brand: "b_old" } });
  assert.ok("value" in edit && edit.value.values.wfc_fin_brand === "b_old");

  const rows = [link({ name: "A", brand: "b_col" }), link({ name: "B" }), link({ name: "C", brand: "b_ana" })];
  const names = (brand: string) => filterFinFiles(rows, { ...DEFAULT_FIN_FILE_QUERY, brand }, COLUMNS).map((r) => r.name);
  assert.deepEqual(names("all"), ["A", "B", "C"]);
  assert.deepEqual(names("b_col"), ["A"]);
  assert.deepEqual(names("none"), ["B"]);
  assert.equal(isFinFileFiltered({ ...DEFAULT_FIN_FILE_QUERY, brand: "b_col" }), true);
  assert.equal(parseFinFileQuery({ brand: "none" }).brand, "none");
  assert.equal(parseFinFileQuery({ brand: "b_col" }).brand, "b_col");
  assert.equal(parseFinFileQuery({ brand: "x y" }).brand, "all");
  assert.equal(finRowBrandId(rows[0], COLUMNS), "b_col");
  assert.equal(finRowBrandId(rows[1], COLUMNS), null);

  assert.equal(finBrandLabel(BRANDS[0]), "Collagen · Adiva");
  assert.deepEqual(finBrandSelectOptions(BRANDS, null).map((b) => b.id), ["b_ana", "b_col"]);
  assert.deepEqual(finBrandSelectOptions(BRANDS, "b_old").map((b) => b.id), ["b_ana", "b_col", "b_old"]);
});
