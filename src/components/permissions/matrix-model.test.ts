// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/components/permissions/matrix-model.test.ts
// Mô hình ma trận dùng chung: gộp cặp của mình / người khác thành 1 dòng 3 mức, quyền ngầm, bật / tắt nhóm, đếm thay đổi,
// tóm tắt vai trò. Dựng trên catalog thật của space (OWN_PERMISSION, IMPLIED_SPACE_PERMISSIONS).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildRows,
  changedCellCount,
  effectivePermissions,
  groupTally,
  pairLabel,
  pairLevel,
  rowLocked,
  rowMatches,
  normalizeSearch,
  setGroup,
  setPairLevel,
  summarizeRole,
  toggleSingle,
  type MatrixGroup,
  type MatrixRow,
} from "./matrix-model";
import { spaceMatrixGroups, spaceMatrixRules } from "../spaces/roles/space-matrix-config";
import { defaultRolePermissions, LOCKED_SPACE_PERMISSIONS, spacePermissionCatalog } from "@/lib/space-permissions";
import { testTranslator } from "@/i18n/test-translator";
const tSpaceMatrixConfig = testTranslator("components.spaces.roles.spaceMatrixConfig");
const tMatrixModel = testTranslator("components.permissions.matrixModel");

const groups = spaceMatrixGroups(tSpaceMatrixConfig, tMatrixModel, spacePermissionCatalog("CRM"));
const rules = spaceMatrixRules(LOCKED_SPACE_PERMISSIONS);
const rows = groups.flatMap((g) => g.rows);
const keys = rows.flatMap((r) => (r.kind === "pair" ? [r.ownKey, r.othersKey] : [r.key]));
const row = (id: string) => rows.find((r) => r.id === id) as MatrixRow;
const pair = (id: string) => row(id) as Extract<MatrixRow, { kind: "pair" }>;
const work = groups.find((g) => g.key === "work") as MatrixGroup;

test("buildRows: mỗi cặp của mình / người khác thành 1 dòng, đứng ở vị trí vế đầu", () => {
  const ids = work.rows.map((r) => r.id);
  assert.deepEqual(ids.slice(0, 3), ["issue.create", "issue.edit", "issue.delete"]);
  assert.deepEqual(
    rows.filter((r) => r.kind === "pair").map((r) => r.id),
    ["issue.edit", "issue.delete", "customer.edit", "customer.delete", "sales.orders.manage"],
  );
  assert.equal(pair("issue.edit").label, "Sửa việc");
  assert.equal(pair("customer.delete").label, "Xoá khách hàng");
  assert.equal(pair("sales.orders.manage").label, "Tạo / sửa / chốt / xuất kho đơn hàng");
  assert.match(pair("issue.edit").hint ?? "", /^Của mình: .*\nTất cả: /);
});

test("buildRows: thiếu 1 vế → quyền đơn", () => {
  const out = buildRows(tMatrixModel, [{ key: "goals.edit", label: "Sửa goal của người khác" }], (k) => (k === "goals.edit" ? "goals.edit_own" : undefined));
  assert.deepEqual(out, [{ kind: "single", id: "goals.edit", key: "goals.edit", label: "Sửa goal của người khác", hint: undefined }]);
});

test("pairLabel: bỏ phần 'của mình (…)' ở nhãn toàn app", () => {
  assert.equal(pairLabel({ key: "a_own", label: "Sửa goal của mình (mình là PIC hoặc người tạo)" }, { key: "a", label: "Sửa goal của người khác" }), "Sửa goal");
});

test("setPairLevel: Tất cả lưu cả 2 key, Của mình chỉ key của mình, Không bỏ cả 2; Tất cả lặp lại không tạo nháp", () => {
  const p = pair("issue.edit");
  assert.deepEqual(new Set(setPairLevel(["space.view"], p, "all")), new Set(["space.view", "issue.edit", "issue.edit_own"]));
  assert.deepEqual(new Set(setPairLevel(["issue.edit", "issue.edit_own"], p, "own")), new Set(["issue.edit_own"]));
  assert.deepEqual(setPairLevel(["issue.edit", "issue.edit_own", "x"], p, "none"), ["x"]);
  assert.deepEqual(setPairLevel(["issue.edit"], p, "all"), ["issue.edit"]);
});

test("pairLevel đọc quyền hiệu lực: chỉ có key người khác vẫn là Tất cả", () => {
  const eff = effectivePermissions(["issue.edit"], rules, keys);
  assert.equal(pairLevel(eff, pair("issue.edit")), "all");
  assert.equal(pairLevel(effectivePermissions(["issue.edit_own"], rules, keys), pair("issue.edit")), "own");
  assert.equal(pairLevel(effectivePermissions([], rules, keys), pair("issue.edit")), "none");
});

test("effectivePermissions: quyền luôn bật + quyền ngầm (kho, bình luận)", () => {
  const eff = effectivePermissions(["sales.inventory.manage", "customer.edit_own"], rules, keys);
  assert.ok(eff.has("space.view"));
  assert.ok(eff.has("sales.inventory.view"));
  assert.ok(eff.has("comment.create"));
  assert.ok(!eff.has("customer.edit"));
});

test("toggleSingle: không bỏ được quyền luôn bật", () => {
  assert.deepEqual(toggleSingle(["space.view"], "space.view", false, LOCKED_SPACE_PERMISSIONS), ["space.view"]);
  assert.deepEqual(new Set(toggleSingle(["space.view"], "sprint.manage", true, LOCKED_SPACE_PERMISSIONS)), new Set(["space.view", "sprint.manage"]));
});

test("setGroup + groupTally: bật hết nhóm = mọi dòng mức cao nhất; tắt hết giữ quyền ngoài nhóm", () => {
  const all = setGroup(["space.view", "customer.create"], work, true, LOCKED_SPACE_PERMISSIONS);
  const tally = groupTally(effectivePermissions(all, rules, keys), work, LOCKED_SPACE_PERMISSIONS);
  assert.equal(tally.granted, tally.total);
  assert.ok(tally.full);
  const none = setGroup(all, work, false, LOCKED_SPACE_PERMISSIONS);
  assert.deepEqual(new Set(none), new Set(["space.view", "customer.create"]));
  const t2 = groupTally(effectivePermissions(none, rules, keys), work, LOCKED_SPACE_PERMISSIONS);
  assert.equal(t2.granted, 0);
  assert.ok(!t2.full);
});

test("dòng khoá theo người xem (OGS-168): bật / tắt cả nhóm bỏ qua dòng khoá, nút nhóm không tính dòng khoá", () => {
  const hr: MatrixGroup = {
    key: "hr",
    label: "Nhân sự",
    rows: [
      { kind: "single", id: "hr.view", key: "hr.view", label: "Xem hồ sơ" },
      { kind: "single", id: "hr.salary", key: "hr.salary", label: "Xem lương" },
      { kind: "pair", id: "hr.edit", ownKey: "hr.edit_own", othersKey: "hr.edit", label: "Sửa hồ sơ" },
    ],
  };
  const locked = new Set(["hr.salary"]);
  assert.ok(rowLocked(hr.rows[1], locked));
  assert.ok(!rowLocked(hr.rows[0], locked));
  assert.ok(!rowLocked(hr.rows[1], undefined));
  assert.ok(rowLocked(hr.rows[2], new Set(["hr.edit_own"])));
  // Bật hết: không tự bật ô lương; tắt hết: không tự gỡ ô lương đã có.
  assert.deepEqual(new Set(setGroup([], hr, true, [], locked)), new Set(["hr.view", "hr.edit", "hr.edit_own"]));
  assert.deepEqual(new Set(setGroup(["hr.view", "hr.salary"], hr, false, [], locked)), new Set(["hr.salary"]));
  // Mọi dòng sửa được đã bật → "Tắt hết" dù ô lương (khoá) đang tắt.
  const on = new Set(["hr.view", "hr.edit", "hr.edit_own"]);
  assert.ok(groupTally(on, hr, [], locked).full);
  assert.ok(!groupTally(on, hr, []).full);
  // Nhóm chỉ còn dòng khoá → không có nút bật / tắt cả nhóm.
  const onlySalary: MatrixGroup = { ...hr, rows: [hr.rows[1]] };
  assert.ok(!groupTally(new Set(), onlySalary, [], locked).editable);
});

test("changedCellCount: đếm theo ô (1 cặp đổi mức = 1 thay đổi)", () => {
  const saved = ["space.view", "issue.edit_own"];
  assert.equal(changedCellCount(groups, ["space.view", "issue.edit", "issue.edit_own"], saved), 1);
  assert.equal(changedCellCount(groups, ["space.view", "issue.edit_own", "sheet.manage", "space.manage"], saved), 2);
  assert.equal(changedCellCount(groups, saved, saved), 0);
});

test("summarizeRole: câu tóm tắt vai trò dựng sẵn", () => {
  const highlights = [{ key: "space.manage", on: "Quản trị space", off: "Không quản trị space" }];
  const say = (key: "manager" | "member" | "viewer") =>
    summarizeRole(tMatrixModel, effectivePermissions(defaultRolePermissions(key, "CRM"), rules, keys), groups, { highlights, locked: false }).phrases;
  assert.deepEqual(say("manager"), ["Sửa / xoá mọi thứ", "Không quản trị space"]);
  assert.deepEqual(say("member"), ["Sửa / xoá đồ của mình", "Không quản trị space"]);
  assert.deepEqual(say("viewer"), ["Chỉ xem"]);
  const owner = summarizeRole(tMatrixModel, new Set(keys), groups, { highlights, locked: true });
  assert.equal(owner.granted, owner.total);
  const goal = summarizeRole(tMatrixModel, new Set(["goals.edit_own"]), [{ key: "g", label: "Goals", rows: [{ kind: "pair", id: "goals.edit", ownKey: "goals.edit_own", othersKey: "goals.edit", label: "Sửa goal" }] }], {
    highlights: [],
    locked: false,
    noun: "goal",
  });
  assert.deepEqual(goal.phrases, ["Sửa goal của mình"]);
});

test("rowMatches: tìm không dấu theo nhãn + mô tả", () => {
  assert.ok(rowMatches(pair("issue.delete"), normalizeSearch("xoa viec")));
  assert.ok(rowMatches(row("sales.inventory.view"), normalizeSearch("KHO")));
  assert.ok(!rowMatches(row("sheet.manage"), normalizeSearch("khách")));
});
