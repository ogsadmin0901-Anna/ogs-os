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
  CLIENT_STATUS_RULE_SINCE,
  STATUS_RULE_MSG,
  STATUS_STRIP_CELLS,
  autoStatusTarget,
  isLegacyClient,
  isStatusCeo,
  isStatusStripCell,
  manualStatusProblem,
  statusChangeSource,
  stripCellOf,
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

test("ánh xạ 7 trạng thái hồ sơ cũ → 5 trạng thái (Anna chốt 19/12; OGS-394: Dealing contract → Đang đàm phán HĐ)", () => {
  const expected: Record<string, string> = {
    Pitching: "PITCHING",
    "Dealing contract": "NEGOTIATING",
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
  // OGS-394: 2 chiều khớp nhau — Đang đàm phán HĐ ↔ "Dealing contract".
  for (const s of CLIENT_STATUSES) assert.equal(statusFromLegacyName(STATUS_TO_LEGACY_NAME[s]), s, s);
  const catalog = DEFAULT_PROFILE_STATUSES.map((name, i) => ({ id: `s${i}`, name, active: true }));
  const idOf = (name: string) => catalog.find((c) => c.name === name)!.id;
  assert.equal(legacyStatusIdFor("PAUSED", null, catalog), idOf("Pending"));
  assert.equal(legacyStatusIdFor("INACTIVE", null, catalog), idOf("Inactive/ Closed"));
  assert.equal(legacyStatusIdFor("CANCELLED", { id: idOf("Active"), name: "Active" }, catalog), idOf("Cancel"));
  // Mục hiện tại đã khớp trạng thái mới → giữ (Sign off vẫn là ACTIVE). OGS-394: khách "Dealing contract" đổi sang PITCHING → mục Pitching
  // (không còn khách Đang chào dịch vụ mang mục "Dealing contract").
  assert.equal(legacyStatusIdFor("PITCHING", { id: idOf("Dealing contract"), name: "Dealing contract" }, catalog), idOf("Pitching"));
  assert.equal(legacyStatusIdFor("NEGOTIATING", { id: idOf("Dealing contract"), name: "Dealing contract" }, catalog), idOf("Dealing contract"));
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
  // File OGS-169 đã chạy (không sửa): "Dealing contract" khi đó gộp vào PITCHING — OGS-394 sửa lại bằng file SQL riêng → NEGOTIATING.
  for (const [key, status] of pairs) {
    if (key === "dealing contract") assert.equal(status, "PITCHING");
    else assert.equal(statusFromLegacyName(key), status, key);
  }
  assert.equal(statusFromLegacyName("dealing contract"), "NEGOTIATING");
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
  // OGS-394: chọn "Dealing contract" → Đang đàm phán HĐ (dải trạng thái hiện đúng hồ sơ).
  assert.equal(statusFromLegacyChoice("Dealing contract", "PITCHING"), "NEGOTIATING");
  assert.equal(statusFromLegacyChoice("Dealing contract", "ACTIVE"), "NEGOTIATING");
  assert.equal(statusFromLegacyChoice("Dealing contract", null), "NEGOTIATING");
  // Khách NEGOTIATING chọn mục khác → đổi theo mục đó.
  assert.equal(statusFromLegacyChoice("Active", "NEGOTIATING"), "ACTIVE");
  assert.equal(statusFromLegacyChoice("Pitching", "NEGOTIATING"), "PITCHING");
  assert.equal(statusFromLegacyChoice("Cancel", "NEGOTIATING"), "CANCELLED");
  // Tên lạ → PITCHING như statusFromLegacyName.
  assert.equal(statusFromLegacyChoice("Tự đặt", "NEGOTIATING"), "PITCHING");
  for (const s of CLIENT_STATUSES) assert.equal(statusFromLegacyChoice(STATUS_TO_LEGACY_NAME[s], s), s);
});

// ---------- OGS-394: luật đổi trạng thái ----------

test("OGS-394: dải 5 ô — Đã kết thúc lưu Ngưng hoạt động, khách Đã hủy cũng sáng ô Đã kết thúc", () => {
  assert.deepEqual([...STATUS_STRIP_CELLS], ["PITCHING", "NEGOTIATING", "ACTIVE", "PAUSED", "INACTIVE"]);
  assert.equal(stripCellOf("CANCELLED"), "INACTIVE");
  assert.equal(stripCellOf("NEGOTIATING"), "NEGOTIATING");
  assert.equal(isStatusStripCell("INACTIVE"), true);
  assert.equal(isStatusStripCell("CANCELLED"), false);
  assert.equal(isStatusStripCell("x"), false);
});

test("OGS-394: khách cũ = tạo trước mốc phát hành VÀ chưa có báo giá đã gửi / email đồng ý", () => {
  const before = new Date(CLIENT_STATUS_RULE_SINCE.getTime() - 1);
  const after = new Date(CLIENT_STATUS_RULE_SINCE.getTime());
  assert.equal(isLegacyClient({ createdAt: before, hasSentQuote: false, hasApprovalEmail: false }), true);
  assert.equal(isLegacyClient({ createdAt: after, hasSentQuote: false, hasApprovalEmail: false }), false);
  assert.equal(isLegacyClient({ createdAt: before, hasSentQuote: true, hasApprovalEmail: false }), false);
  assert.equal(isLegacyClient({ createdAt: before, hasSentQuote: false, hasApprovalEmail: true }), false);
  // Mốc là hằng số (giờ VN 30/12/2026), không theo giờ máy.
  assert.equal(CLIENT_STATUS_RULE_SINCE.toISOString(), "2026-12-29T18:00:00.000Z");
});

test("OGS-394: chọn tay — CEO mọi ô; Tạm hoãn / Đã kết thúc ai cũng được; 3 ô đầu với khách mới chỉ CEO (gợi ý bước), khách cũ ai cũng được", () => {
  const staff = (from: Parameters<typeof manualStatusProblem>[0]["from"], to: Parameters<typeof manualStatusProblem>[0]["to"], legacy = false) =>
    manualStatusProblem({ from, to, isCeo: false, legacy });
  for (const to of CLIENT_STATUSES) assert.equal(manualStatusProblem({ from: "PITCHING", to, isCeo: true, legacy: false }), null, to);
  assert.equal(staff("PITCHING", "PAUSED"), null);
  assert.equal(staff("ACTIVE", "INACTIVE"), null);
  assert.equal(staff("PITCHING", "NEGOTIATING"), STATUS_RULE_MSG.needQuoteSent);
  assert.equal(staff("PAUSED", "PITCHING"), STATUS_RULE_MSG.needQuoteSent);
  assert.equal(staff("NEGOTIATING", "ACTIVE"), STATUS_RULE_MSG.needApprovalEmail);
  // Khách cũ (AC2: Adiva) — cả 5 ô.
  for (const to of STATUS_STRIP_CELLS) assert.equal(staff("NEGOTIATING", to, true), null, to);
  // Không đổi gì / tạo khách mới ở trạng thái mặc định → được.
  assert.equal(staff("ACTIVE", "ACTIVE"), null);
  assert.equal(staff(null, "PITCHING"), null);
  assert.equal(staff(null, "ACTIVE"), STATUS_RULE_MSG.needApprovalEmail);
  // "Khách cũ" chỉ đọc khi cần.
  let reads = 0;
  const lazy = () => (reads++, true);
  assert.equal(manualStatusProblem({ from: "PITCHING", to: "PAUSED", isCeo: false, legacy: lazy }), null);
  assert.equal(manualStatusProblem({ from: "PITCHING", to: "ACTIVE", isCeo: true, legacy: lazy }), null);
  assert.equal(reads, 0);
  assert.equal(manualStatusProblem({ from: "PITCHING", to: "ACTIVE", isCeo: false, legacy: lazy }), null);
  assert.equal(reads, 1);
});

test("OGS-394: CEO theo luật = phạm vi all, không phải bot; Manager như người thường", () => {
  const limited = (groups: string[]): WorkViewScope => ({ kind: "limited", userId: "u", groups: groups as never, clientTeamIds: [], internalTeamIds: [], ownTeamId: null });
  assert.equal(isStatusCeo({ kind: "all" }, false), true);
  assert.equal(isStatusCeo({ kind: "all" }, true), false);
  assert.equal(isStatusCeo(limited(["manager"]), false), false);
});

test("OGS-394: tự đổi chỉ tiến lên — gửi báo giá → Đang đàm phán HĐ, email đồng ý / khách xác nhận → Đang hoạt động; Tạm hoãn / Ngưng / Hủy giữ nguyên", () => {
  assert.equal(autoStatusTarget("PITCHING", "quote_sent"), "NEGOTIATING");
  assert.equal(autoStatusTarget("NEGOTIATING", "quote_sent"), null);
  assert.equal(autoStatusTarget("ACTIVE", "quote_sent"), null);
  assert.equal(autoStatusTarget("PITCHING", "approval_email"), "ACTIVE");
  assert.equal(autoStatusTarget("NEGOTIATING", "approval_email"), "ACTIVE");
  assert.equal(autoStatusTarget("NEGOTIATING", "quote_confirmed"), "ACTIVE");
  for (const from of ["ACTIVE", "PAUSED", "INACTIVE", "CANCELLED"] as const) {
    for (const step of ["quote_sent", "approval_email", "quote_confirmed"] as const) assert.equal(autoStatusTarget(from, step), null, `${from} ${step}`);
  }
  assert.equal(statusChangeSource({ by: "manual", isCeo: false }), "manual");
  assert.equal(statusChangeSource({ by: "auto", step: "approval_email" }), "approval_email");
});

test("OGS-394: mọi đường đổi tay đi qua setCustomerStatus với luật chọn tay; báo giá gửi khách / nộp email đồng ý gắn tự đổi", () => {
  const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf8");
  const crm = read("src", "actions", "crm.ts");
  assert.equal((crm.match(/change: \{ by: "manual", isCeo: isStatusCeo\(/g) ?? []).length, 2);
  const screen = read("src", "actions", "clients-screen.ts");
  assert.match(screen, /export async function changeClientStatusFromStrip[\s\S]*?setCustomerStatus\(tx, \{[\s\S]*?change: \{ by: "manual", isCeo: isStatusCeo\(/);
  const quotes = read("src", "lib", "quotes", "quote-store.ts");
  assert.match(quotes, /if \(input\.action === "send"\) await autoAdvanceCustomerStatus\(tx, \{ customerId: q\.clientId, step: "quote_sent"/);
  assert.match(quotes, /step: "quote_confirmed"/);
  const issue = read("src", "lib", "projects", "project-issue-store.ts");
  assert.match(issue, /tryActivateCustomer\(tx, \{[\s\S]*?step: "approval_email"/);
  const db = read("src", "lib", "crm", "customer-status-db.ts");
  assert.match(db, /manualStatusProblem\(/);
  assert.match(db, /autoStatusTarget\(/);
  assert.doesNotMatch(db, /customerActiveMissing/);
});
