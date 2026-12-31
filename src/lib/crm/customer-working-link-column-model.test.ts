import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DEFAULT_WORKING_LINK_COLUMNS,
  WORKING_LINK_COLUMN_MSG,
  WORKING_LINK_COLUMN_TYPES,
  canConfigureWorkingLinkColumns,
  canHideColumn,
  compareColumns,
  convertColumnValues,
  isLockedColumn,
  isValidColumnOrder,
  isValidDate,
  moveColumn,
  parseColumnDraft,
  readOptions,
  type WorkingLinkColumn,
} from "./customer-working-link-column-model";

const COLS: WorkingLinkColumn[] = DEFAULT_WORKING_LINK_COLUMNS.map((c) => ({ ...c, options: c.options.map((o) => ({ ...o })) }));
const byKey = (k: string) => COLS.find((c) => c.key === k)!;

test("mặc định đúng 6 cột như Notion, chữ giữ nguyên tiếng Anh; OGS-431: URL + Created date hiện sẵn", () => {
  assert.deepEqual(COLS.map((c) => c.name), ["Name", "URL", "Type", "Source", "Status", "Created date"]);
  assert.deepEqual(COLS.filter((c) => c.hidden), []);
  assert.deepEqual(COLS.map((c) => c.type), ["TEXT", "URL", "MULTI_SELECT", "SELECT", "SELECT", "CREATED_TIME"]);
  assert.deepEqual(byKey("type").options.map((o) => o.name), ["Sales Plan P&L", "Contract", "Quotation", "Market Research", "Brief", "Report"]);
  assert.deepEqual(byKey("source").options.map((o) => o.name), ["Internal", "External OGS x Pmax", "External OGS x Pmax x Client"]);
  assert.deepEqual(byKey("status").options.map((o) => o.name), ["Active", "Closed"]);
});

test("file SQL tạo sẵn đúng các id cột / lựa chọn mặc định", () => {
  const sql = readFileSync(join(__dirname, "..", "..", "..", "prisma", "sql", "2026-12-26-ogs271-working-link-columns.sql"), "utf8");
  for (const c of COLS) {
    // OGS-431 đổi tên mặc định "Created time" → "Created date" (file OGS-271 đã chạy giữ tên cũ; DB đổi bằng file 2026-12-31-ogs431-2).
    const name = c.key === "created_time" ? "Created time" : c.name;
    assert.ok(sql.includes(`('${c.id}', '${c.key}', '${name}', '${c.type}', ${c.position}, false,`), c.id);
    for (const o of c.options) assert.ok(sql.includes(`{"id": "${o.id}", "name": "${o.name}", "color": "${o.color}"${o.key ? `, "key": "${o.key}"` : ""}}`), o.id);
  }
  assert.ok(!/^\s*(BEGIN|COMMIT)\b/im.test(sql));
  assert.match(sql, /ON CONFLICT DO NOTHING;/);
});

test("cột khoá: Name / URL / Source / Status; Name không ẩn được; Type, Created time xoá được", () => {
  assert.deepEqual(COLS.filter(isLockedColumn).map((c) => c.key), ["name", "url", "source", "status"]);
  assert.equal(canHideColumn(byKey("name")), false);
  assert.equal(canHideColumn(byKey("status")), true);
  assert.equal(isLockedColumn({ key: null }), false);
});

test("quyền sửa cột: CEO, Manager (không phải Finance)", () => {
  assert.equal(canConfigureWorkingLinkColumns({ isCeo: true, isManager: false, isFinance: false }), true);
  assert.equal(canConfigureWorkingLinkColumns({ isCeo: false, isManager: true, isFinance: false }), true);
  assert.equal(canConfigureWorkingLinkColumns({ isCeo: false, isManager: true, isFinance: true }), false);
  assert.equal(canConfigureWorkingLinkColumns({ isCeo: false, isManager: false, isFinance: false }), false);
});

test("form cột: tên bắt buộc / không trùng, kiểu hợp lệ, cột khoá không đổi kiểu", () => {
  assert.deepEqual(parseColumnDraft({ name: " ", type: "TEXT", options: [] }, null, COLS), { error: WORKING_LINK_COLUMN_MSG.columnNameRequired });
  assert.deepEqual(parseColumnDraft({ name: "status", type: "TEXT", options: [] }, null, COLS), { error: WORKING_LINK_COLUMN_MSG.columnNameTaken });
  assert.deepEqual(parseColumnDraft({ name: "Ghi chú", type: "FORMULA", options: [] }, null, COLS), { error: WORKING_LINK_COLUMN_MSG.columnTypeInvalid });
  assert.deepEqual(parseColumnDraft({ name: "Source", type: "TEXT", options: [] }, byKey("source"), COLS), { error: WORKING_LINK_COLUMN_MSG.columnLocked });
  // OGS-431: kiểu BRAND không chọn được ở hộp Thêm / Sửa cột (Client / HR / FIN) — không có trong danh sách, máy chủ từ chối.
  assert.equal((WORKING_LINK_COLUMN_TYPES as readonly string[]).includes("BRAND"), false);
  assert.deepEqual(parseColumnDraft({ name: "Brand", type: "BRAND", options: [] }, null, COLS), { error: WORKING_LINK_COLUMN_MSG.columnTypeInvalid });
  assert.deepEqual(parseColumnDraft({ name: "Type", type: "BRAND", options: [] }, byKey("type"), COLS), { error: WORKING_LINK_COLUMN_MSG.columnTypeInvalid });
  // Cột Brand (FIN): đổi tên được, không đổi sang kiểu khác.
  const brand: WorkingLinkColumn = { id: "wfc_fin_brand", key: "brand", name: "Brand", type: "BRAND", position: 1, hidden: false, options: [] };
  assert.deepEqual(parseColumnDraft({ name: "Nhãn", type: "BRAND", options: [] }, brand, COLS), { value: { name: "Nhãn", type: "BRAND", options: [] } });
  assert.deepEqual(parseColumnDraft({ name: "Brand", type: "TEXT", options: [] }, brand, COLS), { error: WORKING_LINK_COLUMN_MSG.columnLocked });
  // Đổi tên cột của chính nó: không tính trùng.
  assert.deepEqual(parseColumnDraft({ name: " Tên file ", type: "TEXT", options: [{ id: "x", name: "y", color: "red" }] }, byKey("name"), COLS), {
    value: { name: "Tên file", type: "TEXT", options: [] },
  });
});

test("lựa chọn: thêm / đổi tên / đổi màu / xoá; Internal / Active / Closed không xoá được, giữ key", () => {
  const status = byKey("status");
  assert.deepEqual(parseColumnDraft({ name: "Status", type: "SELECT", options: [{ id: "wlo_st_active", name: "Đang dùng", color: "blue" }] }, status, COLS), {
    error: WORKING_LINK_COLUMN_MSG.optionProtected,
  });
  const ok = parseColumnDraft(
    {
      name: "Status",
      type: "SELECT",
      options: [
        { id: "wlo_st_active", name: "Đang dùng", color: "blue" },
        { id: "wlo_st_closed", name: "Closed", color: "lạ" },
        { id: "o_new", name: "Archived", color: "brown" },
        { id: "bad id!", name: "Bỏ", color: "red" },
      ],
    },
    status,
    COLS,
  );
  assert.deepEqual(ok, {
    value: {
      name: "Status",
      type: "SELECT",
      options: [
        { id: "wlo_st_active", name: "Đang dùng", color: "blue", key: "active" },
        { id: "wlo_st_closed", name: "Closed", color: "default", key: "closed" },
        { id: "o_new", name: "Archived", color: "brown" },
      ],
    },
  });
  // Client không tự gắn key cho lựa chọn mới.
  const tagged = parseColumnDraft({ name: "Kênh", type: "SELECT", options: [{ id: "o1", name: "A", color: "red", key: "internal" }] }, null, COLS);
  assert.ok("value" in tagged && tagged.value.options[0].key === undefined);
  assert.deepEqual(parseColumnDraft({ name: "Kênh", type: "SELECT", options: [{ id: "o1", name: " " }] }, null, COLS), { error: WORKING_LINK_COLUMN_MSG.optionNameRequired });
  assert.deepEqual(
    parseColumnDraft({ name: "Kênh", type: "MULTI_SELECT", options: [{ id: "o1", name: "A" }, { id: "o2", name: "a " }] }, null, COLS),
    { error: WORKING_LINK_COLUMN_MSG.optionNameTaken },
  );
});

test("đọc lựa chọn từ DB: bỏ phần tử hỏng / trùng id, màu lạ → default", () => {
  assert.deepEqual(readOptions([{ id: "a", name: "A", color: "red", key: "internal" }, { id: "a", name: "B" }, { name: "C" }, null, { id: "b", name: "B", color: "xx", key: "lạ" }]), [
    { id: "a", name: "A", color: "red", key: "internal" },
    { id: "b", name: "B", color: "default" },
  ]);
  assert.deepEqual(readOptions("x"), []);
});

test("thứ tự cột: sắp theo position, đổi chỗ lên / xuống, kiểm thứ tự gửi lên", () => {
  assert.deepEqual([{ id: "b", position: 1 }, { id: "a", position: 1 }, { id: "c", position: 0 }].sort(compareColumns).map((c) => c.id), ["c", "a", "b"]);
  assert.deepEqual(moveColumn(["a", "b", "c"], "b", -1), ["b", "a", "c"]);
  assert.deepEqual(moveColumn(["a", "b", "c"], "c", 1), ["a", "b", "c"]);
  assert.equal(isValidColumnOrder(["wlc_url", "wlc_name", "wlc_type", "wlc_source", "wlc_status", "wlc_created"], COLS), true);
  assert.equal(isValidColumnOrder(["wlc_url", "wlc_url", "wlc_type", "wlc_source", "wlc_status", "wlc_created"], COLS), false);
  assert.equal(isValidColumnOrder(["wlc_url"], COLS), false);
  assert.equal(isValidColumnOrder("x", COLS), false);
});

test("đổi kiểu cột: chuyển giá trị cũ hợp lý, không hợp thì để trống", () => {
  const opts = [
    { id: "o1", name: "Zalo", color: "blue" as const },
    { id: "o2", name: "Email", color: "red" as const },
  ];
  let n = 0;
  const gen = () => `g${n++}`;
  // Text → Select: tạo lựa chọn từ chữ cũ (trùng tên dùng chung).
  const toSel = convertColumnValues(["Zalo", "zalo ", "", null, "Phone"], { type: "TEXT", options: [] }, { type: "SELECT", options: [] }, gen);
  assert.deepEqual(toSel.values, ["g0", "g0", undefined, undefined, "g1"]);
  assert.deepEqual(toSel.options.map((o) => o.name), ["Zalo", "Phone"]);
  // Multi-select → Text: tên lựa chọn nối bằng dấu phẩy.
  assert.deepEqual(convertColumnValues([["o2", "o1"], ["gone"]], { type: "MULTI_SELECT", options: opts }, { type: "TEXT", options: [] }, gen).values, ["Email, Zalo", undefined]);
  // Select ↔ Multi-select giữ lựa chọn.
  assert.deepEqual(convertColumnValues(["o1"], { type: "SELECT", options: opts }, { type: "MULTI_SELECT", options: opts }, gen).values, [["o1"]]);
  assert.deepEqual(convertColumnValues([["o2", "o1"]], { type: "MULTI_SELECT", options: opts }, { type: "SELECT", options: opts }, gen).values, ["o2"]);
  // Text → Number / Date / Checkbox.
  assert.deepEqual(convertColumnValues(["1,200", "abc"], { type: "TEXT", options: [] }, { type: "NUMBER", options: [] }, gen).values, [1200, undefined]);
  assert.deepEqual(convertColumnValues(["2027-01-31", "31/01/2027"], { type: "TEXT", options: [] }, { type: "DATE", options: [] }, gen).values, ["2027-01-31", undefined]);
  assert.deepEqual(convertColumnValues(["yes", "no"], { type: "TEXT", options: [] }, { type: "CHECKBOX", options: [] }, gen).values, [true, false]);
  // Person chỉ giữ khi vẫn là Person; sang Created time thì bỏ.
  assert.deepEqual(convertColumnValues([["u1"]], { type: "PERSON", options: [] }, { type: "TEXT", options: [] }, gen).values, [undefined]);
  assert.deepEqual(convertColumnValues(["x"], { type: "TEXT", options: [] }, { type: "CREATED_TIME", options: [] }, gen).values, [undefined]);
});

test("ngày hợp lệ trên lịch", () => {
  assert.equal(isValidDate("2028-02-29"), true);
  assert.equal(isValidDate("2027-02-29"), false);
  assert.equal(isValidDate("2027-1-01"), false);
});
