import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_WORKING_LINK_COLUMNS, type WorkingLinkColumn } from "./customer-working-link-column-model";
import {
  canAddWorkingLink,
  canDeleteWorkingLink,
  canEditWorkingLink,
  canSeeWorkingLink,
  compareWorkingLinks,
  defaultWorkingLinkFilter,
  draftFromRow,
  emptyWorkingLinkDraft,
  filterColumns,
  filterWorkingLinks,
  hasDuplicateWorkingLinkUrl,
  isClosedRow,
  isHttpUrl,
  isWorkingLinkFiltered,
  nextWorkingLinkStatus,
  normalizeWorkingLinkUrl,
  parseWorkingLinkInput,
  readCell,
  rowCell,
  workingLinkErrors,
  workingLinkVisibleWhere,
  workingLinkVisibleWhereAnyCustomer,
  WORKING_LINK_MSG,
  type WorkingLinkActor,
  type WorkingLinkFacts,
  type WorkingLinkRow,
} from "./customer-working-link-model";

const base: WorkingLinkActor = { userId: "u-x", isCeo: false, isAdmin: false, isManager: false, isFinance: false };
const ceo = { ...base, userId: "u-ceo", isCeo: true };
const pic = { ...base, userId: "u-pic" };
const creator = { ...base, userId: "u-add" };
const staff = { ...base, userId: "u-staff" };
const manager = { ...base, userId: "u-mgr", isManager: true };
const finance = { ...base, userId: "u-fin", isFinance: true };
const admin = { ...base, userId: "u-admin", isAdmin: true };
const OWNER = "u-pic";
const internal: WorkingLinkFacts = { internal: true, createdById: "u-add" };
const external: WorkingLinkFacts = { internal: false, createdById: "u-add" };

const COLS: WorkingLinkColumn[] = DEFAULT_WORKING_LINK_COLUMNS.map((c) => ({ ...c, options: c.options.map((o) => ({ ...o })) }));

test("AC4: dòng Internal chỉ CEO, PIC, người thêm thấy — Finance, Manager, Staff, Admin thường không thấy", () => {
  for (const a of [ceo, pic, creator]) assert.equal(canSeeWorkingLink(a, OWNER, internal), true, a.userId);
  for (const a of [finance, manager, staff, admin]) assert.equal(canSeeWorkingLink(a, OWNER, internal), false, a.userId);
  // Khách chưa có PIC: không ai "là PIC".
  assert.equal(canSeeWorkingLink({ ...base, userId: "u-pic" }, null, internal), false);
  // Dòng External: ai xem được khách đều thấy.
  for (const a of [ceo, pic, creator, finance, manager, staff, admin]) assert.equal(canSeeWorkingLink(a, OWNER, external), true, a.userId);
  // Dòng không còn người thêm (người dùng bị xoá) — người lạ không "là người thêm".
  assert.equal(canSeeWorkingLink(staff, OWNER, { internal: true, createdById: null }), false);
});

test("AC4: lọc ngay khi lấy danh sách — CEO / PIC không giới hạn, còn lại chỉ dòng không Internal + dòng Internal của mình", () => {
  assert.deepEqual(workingLinkVisibleWhere(ceo, OWNER), {});
  assert.deepEqual(workingLinkVisibleWhere(pic, OWNER), {});
  for (const a of [finance, manager, staff, admin]) {
    assert.deepEqual(workingLinkVisibleWhere(a, OWNER), { OR: [{ internal: false }, { createdById: a.userId }] });
  }
});

test("thêm dòng: ai xem được khách, trừ Finance", () => {
  for (const a of [ceo, pic, staff, manager, admin]) assert.equal(canAddWorkingLink(a), true);
  assert.equal(canAddWorkingLink(finance), false);
});

test("sửa / đổi trạng thái: người thêm, CEO, Manager — và phải xem được dòng (OGS-356: Staff / PIC không sửa link người khác)", () => {
  for (const a of [creator, ceo, manager]) assert.equal(canEditWorkingLink(a, OWNER, external), true, a.userId);
  for (const a of [pic, staff, finance, admin]) assert.equal(canEditWorkingLink(a, OWNER, external), false, a.userId);
  // Manager không thấy dòng Internal → không sửa được.
  assert.equal(canEditWorkingLink(manager, OWNER, internal), false);
  for (const a of [creator, ceo]) assert.equal(canEditWorkingLink(a, OWNER, internal), true, a.userId);
  assert.equal(canEditWorkingLink(pic, OWNER, internal), false);
  // Tài chính chỉ xem: kể cả link mình thêm / mình là PIC.
  assert.equal(canEditWorkingLink({ ...finance, userId: "u-add" }, OWNER, external), false);
});

test("OGS-356: Tài chính không thấy dòng Internal kể cả khi là PIC", () => {
  const finPic = { ...finance, userId: "u-pic" };
  assert.equal(canSeeWorkingLink(finPic, OWNER, internal), false);
  assert.deepEqual(workingLinkVisibleWhere(finPic, OWNER), { OR: [{ internal: false }, { createdById: "u-pic" }] });
});

test("AC5: xoá: người thêm, CEO, Admin — dòng Internal Admin chỉ xoá khi cũng là CEO / PIC / người thêm", () => {
  for (const a of [creator, ceo, admin]) assert.equal(canDeleteWorkingLink(a, OWNER, external), true, a.userId);
  for (const a of [pic, manager, staff, finance]) assert.equal(canDeleteWorkingLink(a, OWNER, external), false, a.userId);
  assert.equal(canDeleteWorkingLink(admin, OWNER, internal), false);
  assert.equal(canDeleteWorkingLink({ ...admin, userId: "u-add" }, OWNER, internal), true);
  assert.equal(canDeleteWorkingLink({ ...admin, isCeo: true }, OWNER, internal), true);
  // PIC thấy dòng Internal nhưng không thuộc nhóm được xoá.
  assert.equal(canDeleteWorkingLink(pic, OWNER, internal), false);
});

test("AC2: URL chỉ nhận http(s) đầy đủ", () => {
  for (const ok of ["https://drive.google.com/file/d/abc/view?usp=sharing", "http://example.com", "HTTPS://docs.google.com/x"]) assert.equal(isHttpUrl(ok), true, ok);
  for (const bad of ["drive.google.com/x", "ftp://a.b", "javascript:alert(1)", "https://", "https://a b.com", "mailto:a@b.c", ""]) assert.equal(isHttpUrl(bad), false, bad);
});

test("form trống: Status = Active, ô theo kiểu cột", () => {
  const d = emptyWorkingLinkDraft(COLS);
  assert.deepEqual(d, { wlc_name: "", wlc_url: "", wlc_type: [], wlc_source: "", wlc_status: "wlo_st_active" });
});

test("AC2: thiếu Name / URL / Type / Source hay URL sai → báo lỗi đúng ô, không lưu", () => {
  assert.deepEqual(workingLinkErrors(COLS, { wlc_name: " ", wlc_url: "", wlc_type: [], wlc_source: "" }), {
    wlc_name: "required",
    wlc_url: "required",
    wlc_type: "multi",
    wlc_source: "select",
  });
  assert.deepEqual(workingLinkErrors(COLS, { wlc_name: "P&L", wlc_url: "drive.google.com/x", wlc_type: ["wlo_type_contract"], wlc_source: "wlo_src_internal" }), {
    wlc_url: "url",
  });
  // Lựa chọn lạ không tính.
  assert.deepEqual(workingLinkErrors(COLS, { wlc_name: "A", wlc_url: "https://x.com", wlc_type: ["NOPE"], wlc_source: "LẠ" }), { wlc_type: "multi", wlc_source: "select" });
  assert.deepEqual(parseWorkingLinkInput(COLS, null), { error: "Name: cần nhập" });
  assert.deepEqual(parseWorkingLinkInput(COLS, { wlc_name: "A", wlc_url: "x", wlc_type: ["wlo_type_brief"], wlc_source: "wlo_src_internal" }), {
    error: "URL: link phải bắt đầu bằng http:// hoặc https://",
  });
});

test("AC2: nhập đủ → giữ nguyên link, Status mặc định Active, Type đúng thứ tự lựa chọn, cờ Internal theo Source", () => {
  const url = "https://docs.google.com/spreadsheets/d/1AbC/edit#gid=0";
  const r = parseWorkingLinkInput(COLS, {
    wlc_name: "  Sales plan Q1 ",
    wlc_url: ` ${url} `,
    wlc_type: ["wlo_type_report", "wlo_type_sales_plan", "wlo_type_report", "X"],
    wlc_source: "wlo_src_internal",
  });
  assert.deepEqual(r, {
    value: {
      name: "Sales plan Q1",
      url,
      values: { wlc_type: ["wlo_type_sales_plan", "wlo_type_report"], wlc_source: "wlo_src_internal", wlc_status: "wlo_st_active" },
      internal: true,
    },
  });
  const ext = parseWorkingLinkInput(COLS, { wlc_name: "A", wlc_url: url, wlc_type: ["wlo_type_brief"], wlc_source: "wlo_src_ogs_pmax" });
  assert.ok("value" in ext && ext.value.internal === false);
});

test("cột người dùng thêm: kiểm + làm sạch theo kiểu (Number, Date, URL, Checkbox, Select, Person), ô trống không lưu", () => {
  const extra: WorkingLinkColumn[] = [
    ...COLS,
    { id: "c_num", key: null, name: "Giá trị", type: "NUMBER", position: 6, hidden: false, options: [] },
    { id: "c_date", key: null, name: "Hạn", type: "DATE", position: 7, hidden: false, options: [] },
    { id: "c_url", key: null, name: "Link phụ", type: "URL", position: 8, hidden: false, options: [] },
    { id: "c_ok", key: null, name: "Đã gửi", type: "CHECKBOX", position: 9, hidden: true, options: [] },
    { id: "c_sel", key: null, name: "Kênh", type: "SELECT", position: 10, hidden: false, options: [{ id: "o1", name: "Zalo", color: "blue" }] },
    { id: "c_p", key: null, name: "Phụ trách", type: "PERSON", position: 11, hidden: false, options: [] },
    { id: "c_txt", key: null, name: "Ghi chú", type: "TEXT", position: 12, hidden: false, options: [] },
  ];
  const ok = { wlc_name: "A", wlc_url: "https://a.com", wlc_type: ["wlo_type_brief"], wlc_source: "wlo_src_ogs_pmax" };
  assert.deepEqual(workingLinkErrors(extra, { ...ok, c_num: "abc", c_date: "2026-02-30", c_url: "a.com" }), { c_num: "number", c_date: "date", c_url: "url" });
  assert.deepEqual(parseWorkingLinkInput(extra, { ...ok, c_num: "abc" }), { error: "Giá trị: phải là số" });
  const r = parseWorkingLinkInput(extra, { ...ok, c_num: "1,500,000", c_date: "2027-01-31", c_url: "", c_ok: true, c_sel: "o1", c_p: ["u1", "u1", "u2"], c_txt: "  " });
  assert.ok("value" in r);
  assert.deepEqual(r.value.values, {
    wlc_type: ["wlo_type_brief"],
    wlc_source: "wlo_src_ogs_pmax",
    wlc_status: "wlo_st_active",
    c_num: 1500000,
    c_date: "2027-01-31",
    c_ok: true,
    c_sel: "o1",
    c_p: ["u1", "u2"],
  });
});

test("Sửa: cột không có trong form giữ giá trị cũ; Type đã bị xoá khỏi bảng → không còn bắt buộc", () => {
  const existing = { name: "Cũ", url: "https://old.com", values: { wlc_type: ["wlo_type_brief"], wlc_source: "wlo_src_internal", wlc_status: "wlo_st_closed" } };
  const r = parseWorkingLinkInput(COLS, { wlc_name: "Mới" }, existing);
  assert.deepEqual(r, {
    value: { name: "Mới", url: "https://old.com", values: { wlc_type: ["wlo_type_brief"], wlc_source: "wlo_src_internal", wlc_status: "wlo_st_closed" }, internal: true },
  });
  const noType = COLS.filter((c) => c.key !== "type");
  assert.ok("value" in parseWorkingLinkInput(noType, { wlc_name: "A", wlc_url: "https://a.com", wlc_source: "wlo_src_ogs_pmax" }));
});

test("đọc ô: bỏ lựa chọn đã xoá / sai kiểu", () => {
  const type = COLS.find((c) => c.key === "type")!;
  assert.deepEqual(readCell(type, ["wlo_type_brief", "gone", "wlo_type_brief"]), ["wlo_type_brief"]);
  assert.equal(readCell(type, ["gone"]), null);
  assert.equal(readCell({ type: "NUMBER", options: [] }, "12"), null);
  assert.equal(readCell({ type: "DATE", options: [] }, "2027-13-01"), null);
  assert.equal(readCell({ type: "CHECKBOX", options: [] }, true), true);
});

const row = (id: string, cells: WorkingLinkRow["cells"]): WorkingLinkRow => ({
  id,
  name: `Link ${id}`,
  url: "https://a.com",
  cells,
  createdByName: "An",
  createdAt: "2026-12-26T00:00:00.000Z",
  canEdit: true,
  canDelete: true,
});
const rows = [
  row("1", { wlc_type: ["wlo_type_contract"], wlc_source: "wlo_src_internal", wlc_status: "wlo_st_active" }),
  row("2", { wlc_type: ["wlo_type_brief", "wlo_type_report"], wlc_source: "wlo_src_ogs_pmax", wlc_status: "wlo_st_closed" }),
  row("3", { wlc_type: ["wlo_type_report"], wlc_source: "wlo_src_ogs_pmax", wlc_status: "wlo_st_active" }),
];
const ids = (r: readonly { id: string }[]) => r.map((x) => x.id);

test("AC3: mặc định ẩn Closed; lọc Status / Type / Source đúng", () => {
  const def = defaultWorkingLinkFilter(COLS);
  assert.deepEqual(def, { wlc_status: "wlo_st_active" });
  assert.deepEqual(ids(filterWorkingLinks(rows, COLS, def)), ["1", "3"]);
  assert.deepEqual(ids(filterWorkingLinks(rows, COLS, { wlc_status: "wlo_st_closed" })), ["2"]);
  assert.deepEqual(ids(filterWorkingLinks(rows, COLS, { wlc_status: "" })), ["1", "2", "3"]);
  assert.deepEqual(ids(filterWorkingLinks(rows, COLS, { wlc_status: "", wlc_type: "wlo_type_report" })), ["2", "3"]);
  assert.deepEqual(ids(filterWorkingLinks(rows, COLS, { wlc_status: "", wlc_source: "wlo_src_internal" })), ["1"]);
  assert.deepEqual(ids(filterWorkingLinks(rows, COLS, { wlc_type: "wlo_type_report", wlc_source: "wlo_src_ogs_pmax", wlc_status: "wlo_st_active" })), ["3"]);
  assert.equal(isWorkingLinkFiltered(def, COLS), false);
  assert.equal(isWorkingLinkFiltered({ wlc_status: "" }, COLS), true);
  assert.equal(isWorkingLinkFiltered({ ...def, wlc_type: "" }, COLS), false);
});

test("ô lọc: các cột Select / Multi-select đang hiện, Status luôn có (kể cả khi ẩn)", () => {
  assert.deepEqual(filterColumns(COLS).map((c) => c.key), ["type", "source", "status"]);
  const hidden = COLS.map((c) => (c.key === "status" || c.key === "type" ? { ...c, hidden: true } : c));
  assert.deepEqual(filterColumns(hidden).map((c) => c.key), ["source", "status"]);
});

test("đổi trạng thái Active ↔ Closed; ô Name / URL / Created time lấy từ cột thật", () => {
  assert.equal(isClosedRow(rows[1], COLS), true);
  assert.equal(nextWorkingLinkStatus(rows[0], COLS), "closed");
  assert.equal(nextWorkingLinkStatus(rows[1], COLS), "active");
  const [name, url, , , , created] = COLS;
  assert.equal(rowCell(name, rows[0]), "Link 1");
  assert.equal(rowCell(url, rows[0]), "https://a.com");
  assert.equal(rowCell(created, rows[0]), "2026-12-26T00:00:00.000Z");
  assert.deepEqual(draftFromRow(COLS, rows[1]), {
    wlc_name: "Link 2",
    wlc_url: "https://a.com",
    wlc_type: ["wlo_type_brief", "wlo_type_report"],
    wlc_source: "wlo_src_ogs_pmax",
    wlc_status: "wlo_st_closed",
  });
});

test("thứ tự: mới thêm trước", () => {
  const a = { createdAt: "2026-12-20T00:00:00.000Z", name: "B" };
  const b = { createdAt: "2026-12-26T00:00:00.000Z", name: "A" };
  assert.deepEqual([a, b].sort(compareWorkingLinks), [b, a]);
});

// ---------- OGS-359 — chặn trùng URL + chế độ Tất cả khách ----------

test("OGS-359 AC4: so trùng URL — bỏ khoảng trắng 2 đầu, tên miền không phân biệt hoa thường, bỏ / cuối", () => {
  assert.equal(normalizeWorkingLinkUrl("https://A.com/x"), "https://a.com/x");
  assert.equal(normalizeWorkingLinkUrl("  https://a.com/x/ "), "https://a.com/x");
  assert.equal(normalizeWorkingLinkUrl("HTTPS://Docs.Google.com/d/AbC//"), "https://docs.google.com/d/AbC");
  assert.equal(normalizeWorkingLinkUrl("https://a.com"), "https://a.com");
  assert.equal(normalizeWorkingLinkUrl("https://a.com/"), "https://a.com");
  assert.equal(hasDuplicateWorkingLinkUrl("https://a.com/x/", ["https://A.com/x"]), true);
  assert.equal(hasDuplicateWorkingLinkUrl(" https://A.COM/x ", ["https://other.com", "https://a.com/x/"]), true);
  // Đường dẫn / tham số giữ hoa thường (link Drive phân biệt hoa thường), http ≠ https.
  assert.equal(hasDuplicateWorkingLinkUrl("https://a.com/X", ["https://a.com/x"]), false);
  assert.equal(hasDuplicateWorkingLinkUrl("http://a.com/x", ["https://a.com/x"]), false);
  assert.equal(hasDuplicateWorkingLinkUrl("https://a.com/x?id=1", ["https://a.com/x?id=2"]), false);
  assert.equal(hasDuplicateWorkingLinkUrl("https://a.com/x", []), false);
  // Câu báo không nêu tên dòng đã có (không lộ dòng Internal).
  assert.equal(WORKING_LINK_MSG.duplicate, "Link này đã có ở khách này");
});

/** Chạy điều kiện Prisma của workingLinkVisibleWhereAnyCustomer trên 1 dòng (chỉ các dạng hàm đó trả). */
function evalWhere(where: Record<string, unknown>, link: WorkingLinkFacts & { ownerId: string | null }): boolean {
  if (Object.keys(where).length === 0) return true;
  if ("OR" in where) return (where.OR as Record<string, unknown>[]).some((w) => evalWhere(w, link));
  if ("internal" in where) return link.internal === where.internal;
  if ("createdById" in where) return link.createdById === where.createdById;
  if ("customer" in where) return link.ownerId === (where.customer as { ownerId: string }).ownerId;
  throw new Error(`điều kiện lạ: ${JSON.stringify(where)}`);
}

test("OGS-359 AC3: Tất cả khách — điều kiện truy vấn cắt dòng Internal đúng như canSeeWorkingLink, theo PIC của TỪNG khách", () => {
  const actors = [ceo, pic, creator, staff, manager, finance, admin, { ...finance, userId: "u-pic" }, { ...ceo, isFinance: true }];
  for (const a of actors) {
    const where = workingLinkVisibleWhereAnyCustomer(a) as Record<string, unknown>;
    for (const ownerId of [OWNER, "u-other", null, a.userId]) {
      for (const facts of [internal, external, { internal: true, createdById: a.userId }, { internal: true, createdById: null }]) {
        assert.equal(evalWhere(where, { ...facts, ownerId }), canSeeWorkingLink(a, ownerId, facts), `${a.userId} · PIC ${ownerId} · ${JSON.stringify(facts)}`);
      }
    }
  }
  // PIC thấy Internal của khách mình, không thấy Internal của khách khác (trừ dòng mình thêm); Tài chính không thấy Internal.
  assert.equal(canSeeWorkingLink(pic, "u-other", internal), false);
  assert.deepEqual(workingLinkVisibleWhereAnyCustomer(finance), { internal: false });
  assert.deepEqual(workingLinkVisibleWhereAnyCustomer(ceo), {});
});
