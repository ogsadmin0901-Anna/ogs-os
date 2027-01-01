import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  blocksDirectResign,
  canResign,
  isOffboardingItem,
  OFFBOARD_MSG,
  OFFBOARDING_ITEM_LABEL,
  OFFBOARDING_ITEMS,
  offboardingChecklist,
  offboardingProgress,
  parseResignInput,
  realEmployeeWhere,
} from "./offboarding-model";
import { SERVER_ERROR_SOURCES } from "@/i18n/server-error-sources";
import vi from "../../../messages/vi.json";
import en from "../../../messages/en.json";

// OGS-419 — Nghỉ việc + checklist nghỉ việc + lọc hồ sơ gắn tài khoản hệ thống / Bot.

test("checklist: đúng 5 mục cố định theo thứ tự PO chốt (G1)", () => {
  assert.deepEqual(
    OFFBOARDING_ITEMS.map((c) => OFFBOARDING_ITEM_LABEL[c]),
    ["Bàn giao việc", "Thu hồi tài sản", "Khoá tài khoản", "Chốt lương / BHXH", "Rời nhóm chat"],
  );
  assert.ok(isOffboardingItem("HANDOVER"));
  assert.ok(!isOffboardingItem("ONBOARD"));
  assert.ok(!isOffboardingItem(undefined));
});

test("chỉ Thử việc / Đang làm được cho nghỉ việc; form không tự chuyển sang Nghỉ việc", () => {
  assert.equal(canResign("PROBATION"), true);
  assert.equal(canResign("ACTIVE"), true);
  assert.equal(canResign("RESIGNED"), false);
  assert.equal(blocksDirectResign("ACTIVE", "RESIGNED"), true);
  assert.equal(blocksDirectResign(null, "RESIGNED"), true, "tạo mới ở trạng thái Nghỉ việc cũng chặn");
  assert.equal(blocksDirectResign("RESIGNED", "RESIGNED"), false, "hồ sơ đã nghỉ lưu lại vẫn được");
  assert.equal(blocksDirectResign("RESIGNED", "ACTIVE"), false);
  assert.equal(blocksDirectResign("PROBATION", "ACTIVE"), false);
});

test("form Nghỉ việc: ngày bắt buộc, hợp lệ, không trước ngày vào làm; lý do tuỳ chọn ≤ 500", () => {
  const start = new Date(Date.UTC(2026, 0, 10));
  assert.deepEqual(parseResignInput({ resignedOn: "" }, start), { ok: false, error: OFFBOARD_MSG.dateRequired });
  assert.deepEqual(parseResignInput({}, start), { ok: false, error: OFFBOARD_MSG.dateRequired });
  assert.deepEqual(parseResignInput({ resignedOn: "2026-02-30" }, start), { ok: false, error: OFFBOARD_MSG.dateInvalid });
  assert.deepEqual(parseResignInput({ resignedOn: "2026-01-09" }, start), { ok: false, error: OFFBOARD_MSG.dateBeforeStart });
  assert.deepEqual(parseResignInput({ resignedOn: "2026-01-10", reason: "x".repeat(501) }, start), {
    ok: false,
    error: OFFBOARD_MSG.reasonTooLong,
  });
  const ok = parseResignInput({ resignedOn: "2026-01-10", reason: "   " }, start);
  assert.deepEqual(ok, { ok: true, resignedAt: new Date(Date.UTC(2026, 0, 10)), reason: null });
  const withReason = parseResignInput({ resignedOn: "2026-03-01", reason: "  Chuyển việc " }, null);
  assert.ok(withReason.ok && withReason.reason === "Chuyển việc");
});

test("checklist từ DB: đủ 5 mục đúng thứ tự, mục thiếu = chưa xong, mã lạ bị bỏ, bỏ tick thì không còn người tick", () => {
  const at = new Date("2026-05-01T03:00:00.000Z");
  const items = offboardingChecklist([
    { itemCode: "ASSETS", done: true, doneByName: "HR A", doneAt: at },
    { itemCode: "HANDOVER", done: false, doneByName: "cũ", doneAt: at },
    { itemCode: "LA", done: true, doneByName: null, doneAt: null },
  ]);
  assert.deepEqual(items.map((i) => i.code), [...OFFBOARDING_ITEMS]);
  assert.deepEqual(items[1], { code: "ASSETS", done: true, doneByName: "HR A", doneAt: at.toISOString() });
  assert.deepEqual(items[0], { code: "HANDOVER", done: false, doneByName: null, doneAt: null });
  assert.deepEqual(offboardingProgress(items), { done: 1, total: 5 });
});

test("lọc Bot / tài khoản hệ thống: hồ sơ chưa gắn tài khoản hoặc gắn người thật (không role SYSTEM, không username hệ thống)", () => {
  const where = realEmployeeWhere();
  assert.deepEqual(where.OR[0], { userId: null });
  assert.equal(where.OR[1].user.is.role.not, "SYSTEM");
  assert.ok(where.OR[1].user.is.username.notIn.includes("admin"));
});

test("danh sách / tìm kiếm / xuất Excel / drawer dùng chung bộ lọc Bot ở máy chủ", () => {
  const src = readFileSync(join(__dirname, "queries.ts"), "utf8");
  const rows = src.slice(src.indexOf("export async function loadEmployeeRows"), src.indexOf("function birthDateOf"));
  assert.equal((rows.match(/realEmployeeWhere\(\)/g) ?? []).length, 2, "cả nhánh hr.manage và người thường");
  const drawer = src.slice(src.indexOf("export async function loadEmployeeDrawer"));
  assert.ok(drawer.includes("realEmployeeWhere()"));
  const actions = readFileSync(join(__dirname, "..", "..", "actions", "hr-employees.ts"), "utf8");
  // listEmployees + exportEmployees đều qua filteredRows → loadEmployeeRows.
  assert.ok(/async function filteredRows[\s\S]*?loadEmployeeRows\(viewer\)/.test(actions));
  assert.ok(/export async function exportEmployees[\s\S]*?filteredRows\(/.test(actions));
});

test("câu lỗi Nghỉ việc có bản dịch vi + en", () => {
  const sources = new Set(Object.values(SERVER_ERROR_SOURCES));
  for (const msg of Object.values(OFFBOARD_MSG)) assert.ok(sources.has(msg), msg);
  const viDrawer = (vi as unknown as { components: { hr: { employeeDrawer: { muc: Record<string, string> } } } }).components.hr.employeeDrawer;
  const enDrawer = (en as unknown as { components: { hr: { employeeDrawer: { muc: Record<string, string> } } } }).components.hr.employeeDrawer;
  for (const code of OFFBOARDING_ITEMS) {
    assert.equal(viDrawer.muc[code], OFFBOARDING_ITEM_LABEL[code]);
    assert.ok(enDrawer.muc[code]);
  }
});
