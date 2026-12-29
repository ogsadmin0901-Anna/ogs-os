import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  CLIENT_STATUSES,
  CLIENT_STATUS_LABELS,
  CLIENT_STATUS_MSG,
  LEGACY_CANCEL_REASON,
  STATUS_TO_LEGACY_NAME,
  assertCancelReason,
  canCreateClient,
  cancelReasonProblem,
  cleanCancelReason,
  isClientStatus,
  isKnownLegacyStatus,
  legacyFormCancelReason,
  legacyStatusIdFor,
  needsActiveRule,
  statusFromLegacyChoice,
  statusFromLegacyName,
} from "@/lib/crm/client-status-model";
import { DEFAULT_PROFILE_STATUSES } from "@/lib/crm/customer-catalog-model";
import type { WorkViewScope } from "@/lib/tasks/work-view-model";

const ROOT = join(__dirname, "..", "..", "..");

test("6 trạng thái cố định (OGS-356 thêm Đang đàm phán HĐ giữa Đang chào dịch vụ và Đang hoạt động), nhãn đúng spec", () => {
  assert.deepEqual([...CLIENT_STATUSES], ["PITCHING", "NEGOTIATING", "ACTIVE", "PAUSED", "INACTIVE", "CANCELLED"]);
  assert.deepEqual(Object.values(CLIENT_STATUS_LABELS), ["Đang chào dịch vụ", "Đang đàm phán HĐ", "Đang hoạt động", "Tạm hoãn", "Ngưng hoạt động", "Đã hủy"]);
  assert.equal(isClientStatus("ACTIVE"), true);
  assert.equal(isClientStatus("Active"), false);
  assert.equal(isClientStatus("SIGN_OFF"), false);
  assert.equal(isClientStatus(null), false);
});

test("ánh xạ 7 trạng thái hồ sơ cũ → 5 trạng thái (Anna chốt 19/12)", () => {
  const expected: Record<string, string> = {
    Pitching: "PITCHING",
    "Dealing contract": "PITCHING",
    "Sign off": "ACTIVE",
    Active: "ACTIVE",
    "Inactive/ Closed": "INACTIVE",
    Pending: "PAUSED",
    Cancel: "CANCELLED",
  };
  for (const name of DEFAULT_PROFILE_STATUSES) assert.equal(statusFromLegacyName(name), expected[name], name);
  // Không phân biệt hoa thường / khoảng trắng / cách viết dấu "/".
  assert.equal(statusFromLegacyName("  inactive / closed "), "INACTIVE");
  assert.equal(statusFromLegacyName("SIGN  OFF"), "ACTIVE");
  // Không có / tên lạ → PITCHING.
  assert.equal(statusFromLegacyName(null), "PITCHING");
  assert.equal(statusFromLegacyName("Khách VIP"), "PITCHING");
  assert.equal(isKnownLegacyStatus("Khách VIP"), false);
  assert.equal(isKnownLegacyStatus("Dealing contract"), true);
});

test("chiều ngược: trạng thái mới → mục cũ hiển thị ở màn cũ", () => {
  // OGS-356: Đang đàm phán HĐ hiện ở màn cũ là "Dealing contract", nhưng "Dealing contract" cũ vẫn tính Đang chào dịch vụ (không chuyển khách cũ).
  for (const s of CLIENT_STATUSES) assert.equal(statusFromLegacyName(STATUS_TO_LEGACY_NAME[s]), s === "NEGOTIATING" ? "PITCHING" : s, s);
  const catalog = DEFAULT_PROFILE_STATUSES.map((name, i) => ({ id: `s${i}`, name, active: true }));
  const idOf = (name: string) => catalog.find((c) => c.name === name)!.id;
  assert.equal(legacyStatusIdFor("PAUSED", null, catalog), idOf("Pending"));
  assert.equal(legacyStatusIdFor("INACTIVE", null, catalog), idOf("Inactive/ Closed"));
  assert.equal(legacyStatusIdFor("CANCELLED", { id: idOf("Active"), name: "Active" }, catalog), idOf("Cancel"));
  // Mục hiện tại đã khớp trạng thái mới → giữ (Dealing contract vẫn là PITCHING, Sign off vẫn là ACTIVE).
  assert.equal(legacyStatusIdFor("PITCHING", { id: idOf("Dealing contract"), name: "Dealing contract" }, catalog), idOf("Dealing contract"));
  assert.equal(legacyStatusIdFor("ACTIVE", { id: idOf("Sign off"), name: "Sign off" }, catalog), idOf("Sign off"));
  // Mục tên lạ (ánh xạ PITCHING) không được giữ khi đổi sang PITCHING qua API → về mục chuẩn.
  assert.equal(legacyStatusIdFor("PITCHING", { id: "x", name: "Khách VIP" }, catalog), idOf("Pitching"));
  // Ưu tiên mục đang dùng; danh mục không có → null.
  assert.equal(legacyStatusIdFor("PAUSED", null, [{ id: "a", name: "Pending", active: false }, { id: "b", name: "pending", active: true }]), "b");
  assert.equal(legacyStatusIdFor("PAUSED", null, [{ id: "a", name: "Pitching", active: true }]), null);
});

test("lý do hủy: vào Đã hủy bắt buộc, cắt khoảng trắng, ≤ 500 ký tự; rời Đã hủy không nhận lý do mới", () => {
  assert.equal(cleanCancelReason("  hết ngân sách  "), "hết ngân sách");
  assert.equal(cleanCancelReason("   "), null);
  assert.equal(cleanCancelReason(undefined), null);
  assert.equal(cancelReasonProblem({ from: "ACTIVE", to: "CANCELLED", reason: null }), CLIENT_STATUS_MSG.cancelReasonRequired);
  assert.equal(cancelReasonProblem({ from: null, to: "CANCELLED", reason: null }), CLIENT_STATUS_MSG.cancelReasonRequired);
  assert.equal(cancelReasonProblem({ from: "ACTIVE", to: "CANCELLED", reason: "x".repeat(501) }), CLIENT_STATUS_MSG.cancelReasonTooLong);
  assert.equal(cancelReasonProblem({ from: "ACTIVE", to: "CANCELLED", reason: "x".repeat(500) }), null);
  // Đang Đã hủy: không gửi lý do → giữ lý do cũ; gửi → thay.
  assert.equal(cancelReasonProblem({ from: "CANCELLED", to: "CANCELLED", reason: null }), null);
  assert.equal(cancelReasonProblem({ from: "CANCELLED", to: "CANCELLED", reason: "lý do mới" }), null);
  // Rời Đã hủy (giữ lý do cũ) — không nhận lý do mới cho trạng thái khác.
  assert.equal(cancelReasonProblem({ from: "CANCELLED", to: "ACTIVE", reason: null }), null);
  assert.equal(cancelReasonProblem({ from: "PITCHING", to: "PAUSED", reason: "abc" }), CLIENT_STATUS_MSG.cancelReasonNotCancelled);
  assert.throws(
    () => assertCancelReason({ from: "PITCHING", to: "CANCELLED", reason: null }, (m) => new Error(m)),
    { message: CLIENT_STATUS_MSG.cancelReasonRequired },
  );
});

test("luật Active chỉ khi đổi sang ACTIVE (kể cả tạo mới chọn ACTIVE)", () => {
  assert.equal(needsActiveRule("PITCHING", "ACTIVE"), true);
  assert.equal(needsActiveRule(null, "ACTIVE"), true);
  assert.equal(needsActiveRule("ACTIVE", "ACTIVE"), false);
  assert.equal(needsActiveRule("ACTIVE", "PAUSED"), false);
});

test("quyền tạo khách / nhãn: CEO + Commercial Manager; Staff, Finance, People, bot → không", () => {
  const limited = (groups: string[]): WorkViewScope => ({
    kind: "limited",
    userId: "u",
    groups: groups as never,
    clientTeamIds: [],
    internalTeamIds: [],
    ownTeamId: null,
  });
  assert.equal(canCreateClient({ kind: "all" }, false), true, "CEO / Admin");
  assert.equal(canCreateClient(limited(["manager"]), false), true, "Commercial Manager");
  assert.equal(canCreateClient(limited(["manager", "staff"]), false), true, "Manager kiêm vai khác");
  assert.equal(canCreateClient(limited(["staff"]), false), false, "Staff");
  assert.equal(canCreateClient(limited(["finance"]), false), false, "Finance");
  // OGS-329: gộp quyền nhiều vai — kiêm Quản lý kinh doanh thì được (chỉ Finance / Tài chính & Nhân sự vẫn không).
  assert.equal(canCreateClient(limited(["finance", "manager"]), false), true, "Finance kiêm Manager — gộp quyền");
  assert.equal(canCreateClient(limited(["finance", "people", "manager"]), false), true, "Tài chính & Nhân sự kiêm Manager");
  assert.equal(canCreateClient(limited(["finance", "people"]), false), false, "Tài chính & Nhân sự");
  assert.equal(canCreateClient(limited(["people"]), false), false, "People");
  assert.equal(canCreateClient({ kind: "all" }, true), false, "bot chỉ xem");
});

test("form màn cũ: ô Lý do hủy chỉ hiện khi chọn Cancel, bắt buộc khi khách chưa ở Đã hủy", () => {
  assert.deepEqual(legacyFormCancelReason({ currentStatus: "ACTIVE", chosenName: "Pending", reason: "" }), { show: false, missing: false, value: undefined });
  assert.deepEqual(legacyFormCancelReason({ currentStatus: "ACTIVE", chosenName: "Cancel", reason: "  " }), { show: true, missing: true, value: undefined });
  assert.deepEqual(legacyFormCancelReason({ currentStatus: null, chosenName: "cancel", reason: " dừng " }), { show: true, missing: false, value: "dừng" });
  assert.deepEqual(legacyFormCancelReason({ currentStatus: "CANCELLED", chosenName: "Cancel", reason: "" }), { show: true, missing: false, value: undefined });
  // Lý do gửi lên không quá 500 ký tự.
  assert.equal(legacyFormCancelReason({ currentStatus: "ACTIVE", chosenName: "Cancel", reason: "x".repeat(600) }).value?.length, 500);
});

// ---------- File SQL chuyển dữ liệu cũ khớp luật trong code ----------

const sqlFile = readdirSync(join(ROOT, "prisma", "sql")).find((f) => f.endsWith("-ogs169-clients.sql"));
const sql = sqlFile ? readFileSync(join(ROOT, "prisma", "sql", sqlFile), "utf8") : "";

test("file SQL OGS-169: ánh xạ cũ → mới cùng bảng với statusFromLegacyName, lý do mặc định, CHECK", () => {
  assert.ok(sqlFile, "thiếu prisma/sql/…-ogs169-clients.sql");
  const pairs = [...sql.matchAll(/WHEN '([^']+)' THEN '([A-Z]+)'/g)].map((m) => [m[1], m[2]] as const);
  assert.equal(pairs.length, DEFAULT_PROFILE_STATUSES.length);
  for (const [key, status] of pairs) assert.equal(statusFromLegacyName(key), status, key);
  for (const name of DEFAULT_PROFILE_STATUSES) {
    const key = name.normalize("NFC").replace(/\s+/g, " ").trim().replace(/\s*\/\s*/g, "/ ").toLowerCase();
    assert.ok(pairs.some(([k]) => k === key), `SQL thiếu "${name}" (khoá ${key})`);
  }
  assert.ok(sql.includes(`'${LEGACY_CANCEL_REASON}'`), "lý do mặc định khác LEGACY_CANCEL_REASON");
  assert.match(sql, /coalesce\(m\.new_status, 'PITCHING'\)/, "tên lạ / chưa có → PITCHING");
  assert.match(sql, /CHECK \("status" <> 'CANCELLED' OR length\(btrim\(coalesce\("cancel_reason", ''\)\)\) > 0\)/);
  assert.doesNotMatch(sql, /^\s*(BEGIN|COMMIT)\s*;/im, "không tự BEGIN / COMMIT");
  assert.doesNotMatch(sql, /^\\/m, "không lệnh psql");
});

// ---------- Mọi đường ghi trạng thái đi qua hàm chung ----------

test("createCustomer / updateCustomer ghi trạng thái qua planCustomerStatus / setCustomerStatus, không ghi thẳng profileStatusId", () => {
  const crm = readFileSync(join(ROOT, "src", "actions", "crm.ts"), "utf8");
  assert.match(crm, /planCustomerStatus\(tx,/);
  assert.match(crm, /setCustomerStatus\(tx,/);
  assert.doesNotMatch(crm, /assertProfileStatusTransition/);
  assert.doesNotMatch(crm, /profileStatusId: status\.id/);
  // Đường ghi khác đặt profileStatusId chỉ khi TẠO khách với mục mặc định (luôn ánh xạ PITCHING = mặc định cột status).
  const files = ["src/actions/crm-customer-sheet.ts", "src/actions/crm-customer-excel.ts", "src/actions/crm-deal-import.ts"];
  for (const f of files) {
    const text = readFileSync(join(ROOT, f), "utf8");
    assert.doesNotMatch(text, /crmCustomer\.update(Many)?\(\{[^}]*profileStatusId/, `${f} ghi thẳng trạng thái hồ sơ`);
    assert.doesNotMatch(text, /\bstatus: "(ACTIVE|PAUSED|INACTIVE|CANCELLED)"/, `${f} ghi thẳng status`);
  }
});

test("OGS-356: chọn lại mục cũ là ánh xạ ngược của trạng thái hiện tại → giữ trạng thái (NEGOTIATING không bị hạ về PITCHING)", () => {
  assert.equal(statusFromLegacyChoice("Dealing contract", "NEGOTIATING"), "NEGOTIATING");
  // Khách khác chọn "Dealing contract" → vẫn PITCHING như dữ liệu cũ (không tự lên NEGOTIATING).
  assert.equal(statusFromLegacyChoice("Dealing contract", "PITCHING"), "PITCHING");
  assert.equal(statusFromLegacyChoice("Dealing contract", "ACTIVE"), "PITCHING");
  assert.equal(statusFromLegacyChoice("Dealing contract", null), "PITCHING");
  // Khách NEGOTIATING chọn mục khác → đổi theo mục đó.
  assert.equal(statusFromLegacyChoice("Active", "NEGOTIATING"), "ACTIVE");
  assert.equal(statusFromLegacyChoice("Pitching", "NEGOTIATING"), "PITCHING");
  assert.equal(statusFromLegacyChoice("Cancel", "NEGOTIATING"), "CANCELLED");
  // Tên lạ → PITCHING như statusFromLegacyName.
  assert.equal(statusFromLegacyChoice("Tự đặt", "NEGOTIATING"), "PITCHING");
  for (const s of CLIENT_STATUSES) assert.equal(statusFromLegacyChoice(STATUS_TO_LEGACY_NAME[s], s), s);
});
