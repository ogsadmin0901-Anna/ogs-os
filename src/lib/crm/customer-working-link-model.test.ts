import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_WORKING_LINK_FILTER,
  WORKING_LINK_MSG,
  WORKING_LINK_SOURCE_LABEL,
  WORKING_LINK_STATUS_LABEL,
  WORKING_LINK_TYPE_LABEL,
  canAddWorkingLink,
  canDeleteWorkingLink,
  canEditWorkingLink,
  canSeeWorkingLink,
  compareWorkingLinks,
  filterWorkingLinks,
  isHttpUrl,
  isWorkingLinkFiltered,
  nextWorkingLinkStatus,
  parseWorkingLinkInput,
  workingLinkErrors,
  workingLinkVisibleWhere,
  type WorkingLinkActor,
  type WorkingLinkFacts,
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
const internal: WorkingLinkFacts = { source: "INTERNAL", createdById: "u-add" };
const external: WorkingLinkFacts = { source: "EXTERNAL_OGS_PMAX", createdById: "u-add" };

test("chữ Type / Source / Status giữ đúng như Notion", () => {
  assert.deepEqual(Object.values(WORKING_LINK_TYPE_LABEL), ["Sales Plan P&L", "Contract", "Quotation", "Market Research", "Brief", "Report"]);
  assert.deepEqual(Object.values(WORKING_LINK_SOURCE_LABEL), ["Internal", "External OGS x Pmax", "External OGS x Pmax x Client"]);
  assert.deepEqual(Object.values(WORKING_LINK_STATUS_LABEL), ["Active", "Closed"]);
});

test("AC4: dòng Internal chỉ CEO, PIC, người thêm thấy — Finance, Manager, Staff, Admin thường không thấy", () => {
  for (const a of [ceo, pic, creator]) assert.equal(canSeeWorkingLink(a, OWNER, internal), true, a.userId);
  for (const a of [finance, manager, staff, admin]) assert.equal(canSeeWorkingLink(a, OWNER, internal), false, a.userId);
  // Khách chưa có PIC: không ai "là PIC".
  assert.equal(canSeeWorkingLink({ ...base, userId: "u-pic" }, null, internal), false);
  // Dòng External: ai xem được khách đều thấy.
  for (const a of [ceo, pic, creator, finance, manager, staff, admin]) assert.equal(canSeeWorkingLink(a, OWNER, external), true, a.userId);
  // Dòng không còn người thêm (người dùng bị xoá) — người lạ không "là người thêm".
  assert.equal(canSeeWorkingLink(staff, OWNER, { source: "INTERNAL", createdById: null }), false);
});

test("AC4: lọc ngay khi lấy danh sách — CEO / PIC không giới hạn, còn lại chỉ dòng External + dòng Internal của mình", () => {
  assert.deepEqual(workingLinkVisibleWhere(ceo, OWNER), {});
  assert.deepEqual(workingLinkVisibleWhere(pic, OWNER), {});
  for (const a of [finance, manager, staff, admin]) {
    assert.deepEqual(workingLinkVisibleWhere(a, OWNER), { OR: [{ source: { not: "INTERNAL" } }, { createdById: a.userId }] });
  }
});

test("thêm dòng: ai xem được khách, trừ Finance", () => {
  for (const a of [ceo, pic, staff, manager, admin]) assert.equal(canAddWorkingLink(a), true);
  assert.equal(canAddWorkingLink(finance), false);
});

test("sửa / đổi trạng thái: người thêm, PIC, CEO, Manager — và phải xem được dòng", () => {
  for (const a of [creator, pic, ceo, manager]) assert.equal(canEditWorkingLink(a, OWNER, external), true, a.userId);
  for (const a of [staff, finance, admin]) assert.equal(canEditWorkingLink(a, OWNER, external), false, a.userId);
  // Manager không thấy dòng Internal → không sửa được.
  assert.equal(canEditWorkingLink(manager, OWNER, internal), false);
  for (const a of [creator, pic, ceo]) assert.equal(canEditWorkingLink(a, OWNER, internal), true, a.userId);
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

test("AC2: thiếu Name / URL / Type / Source hay URL sai → báo lỗi đúng ô, không lưu", () => {
  assert.deepEqual(workingLinkErrors({ name: " ", url: "", types: [], source: "" }), {
    name: WORKING_LINK_MSG.nameRequired,
    url: WORKING_LINK_MSG.urlRequired,
    types: WORKING_LINK_MSG.typeRequired,
    source: WORKING_LINK_MSG.sourceRequired,
  });
  assert.deepEqual(workingLinkErrors({ name: "P&L", url: "drive.google.com/x", types: ["CONTRACT"], source: "INTERNAL" }), { url: WORKING_LINK_MSG.urlInvalid });
  assert.deepEqual(workingLinkErrors({ name: "P&L", url: "https://x.com", types: ["NOPE"], source: "LẠ" }), {
    types: WORKING_LINK_MSG.typeRequired,
    source: WORKING_LINK_MSG.sourceRequired,
  });
  assert.deepEqual(parseWorkingLinkInput(null), { error: WORKING_LINK_MSG.nameRequired });
  assert.deepEqual(parseWorkingLinkInput({ name: "A", url: "x", types: ["BRIEF"], source: "INTERNAL" }), { error: WORKING_LINK_MSG.urlInvalid });
});

test("AC2: nhập đủ → giữ nguyên link, Type bỏ trùng / bỏ giá trị lạ, đúng thứ tự danh sách", () => {
  const url = "https://docs.google.com/spreadsheets/d/1AbC/edit#gid=0";
  assert.deepEqual(parseWorkingLinkInput({ name: "  Sales plan Q1 ", url: ` ${url} `, types: ["REPORT", "SALES_PLAN_PL", "REPORT", "X"], source: "EXTERNAL_OGS_PMAX_CLIENT" }), {
    value: { name: "Sales plan Q1", url, types: ["SALES_PLAN_PL", "REPORT"], source: "EXTERNAL_OGS_PMAX_CLIENT" },
  });
});

const rows = [
  { id: "1", types: ["CONTRACT" as const], source: "INTERNAL" as const, status: "ACTIVE" as const },
  { id: "2", types: ["BRIEF" as const, "REPORT" as const], source: "EXTERNAL_OGS_PMAX" as const, status: "CLOSED" as const },
  { id: "3", types: ["REPORT" as const], source: "EXTERNAL_OGS_PMAX" as const, status: "ACTIVE" as const },
];
const ids = (r: readonly { id: string }[]) => r.map((x) => x.id);

test("AC3: mặc định ẩn Closed; lọc Status / Type / Source đúng", () => {
  assert.deepEqual(ids(filterWorkingLinks(rows, DEFAULT_WORKING_LINK_FILTER)), ["1", "3"]);
  assert.deepEqual(ids(filterWorkingLinks(rows, { ...DEFAULT_WORKING_LINK_FILTER, status: "CLOSED" })), ["2"]);
  assert.deepEqual(ids(filterWorkingLinks(rows, { type: "", source: "", status: "" })), ["1", "2", "3"]);
  assert.deepEqual(ids(filterWorkingLinks(rows, { type: "REPORT", source: "", status: "" })), ["2", "3"]);
  assert.deepEqual(ids(filterWorkingLinks(rows, { type: "", source: "INTERNAL", status: "" })), ["1"]);
  assert.deepEqual(ids(filterWorkingLinks(rows, { type: "REPORT", source: "EXTERNAL_OGS_PMAX", status: "ACTIVE" })), ["3"]);
  assert.equal(isWorkingLinkFiltered(DEFAULT_WORKING_LINK_FILTER), false);
  assert.equal(isWorkingLinkFiltered({ ...DEFAULT_WORKING_LINK_FILTER, status: "" }), true);
});

test("thứ tự: mới thêm trước; đổi trạng thái Active ↔ Closed", () => {
  const a = { createdAt: "2026-12-20T00:00:00.000Z", name: "B" };
  const b = { createdAt: "2026-12-26T00:00:00.000Z", name: "A" };
  assert.deepEqual([a, b].sort(compareWorkingLinks), [b, a]);
  assert.equal(nextWorkingLinkStatus("ACTIVE"), "CLOSED");
  assert.equal(nextWorkingLinkStatus("CLOSED"), "ACTIVE");
});
