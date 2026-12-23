import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  canEditV63Role,
  V63_ROLE_EDIT_DENIED,
  V63_ROLE_FIELD_VALUES,
  v63RoleFieldMode,
  v63RoleFromField,
  v63RoleOptionDisabled,
  v63RoleToField,
} from "./v63-role-field-model";
import { apiStatusOf } from "./users-api-model";
import { CEO_ONLY_GRANT, ceoOnlyV63RoleBlock } from "@/lib/rbac/role-admin-model";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

test("AC1: chỉ Admin (loại ADMIN) hoặc CEO (cũ / V6.3) đổi được vai V6.3 — vai tự tạo có roles.manage thì không", () => {
  assert.equal(canEditV63Role({ accountRole: "ADMIN", roleKeys: ["admin"] }), true);
  assert.equal(canEditV63Role({ accountRole: "OPERATION", roleKeys: ["ceo"] }), true);
  assert.equal(canEditV63Role({ accountRole: "DEV", roleKeys: ["dev", "v63_ceo"] }), true);
  assert.equal(canEditV63Role({ accountRole: "DEV", roleKeys: ["dev", "quan_ly_phan_quyen"] }), false);
  assert.equal(canEditV63Role({ accountRole: "OPERATION", roleKeys: ["v63_ppl"] }), false);
  assert.equal(canEditV63Role({ accountRole: "SALE", roleKeys: ["v63_mgr"] }), false);
});

test("AC1 / AC5: câu từ chối trả 403 ở API", () => {
  assert.equal(apiStatusOf(V63_ROLE_EDIT_DENIED), 403);
  assert.equal(apiStatusOf(CEO_ONLY_GRANT), 403);
});

test("ô chọn: Chưa gán + 5 vai đúng thứ tự, đổi qua lại cột v63_role", () => {
  assert.deepEqual([...V63_ROLE_FIELD_VALUES], ["none", "ceo", "mgr", "staff", "fin", "ppl"]);
  assert.equal(v63RoleFromField("none"), null);
  assert.equal(v63RoleFromField(""), null);
  assert.equal(v63RoleFromField("fin"), "fin");
  assert.equal(v63RoleToField(null), "none");
  assert.equal(v63RoleToField(undefined), "none");
  assert.equal(v63RoleToField("ceo"), "ceo");
});

test("AC5: Admin chưa là CEO thấy CEO mờ; CEO thì không", () => {
  assert.equal(v63RoleOptionDisabled(false, "ceo"), true);
  assert.equal(v63RoleOptionDisabled(false, "mgr"), false);
  assert.equal(v63RoleOptionDisabled(false, "none"), false);
  assert.equal(v63RoleOptionDisabled(true, "ceo"), false);
  // Luật máy chủ giữ nguyên: không phải CEO gán / gỡ CEO → từ chối.
  assert.equal(ceoOnlyV63RoleBlock(false, null, "ceo"), CEO_ONLY_GRANT);
  assert.equal(ceoOnlyV63RoleBlock(false, "ceo", null), CEO_ONLY_GRANT);
  assert.equal(ceoOnlyV63RoleBlock(false, null, "fin"), null);
});

test("trạng thái ô: chỉ xem / CEO khoá / bot / sửa", () => {
  const base = { canEdit: true, actorIsCeo: false, targetAccountRole: "DEV", targetV63Role: null };
  assert.equal(v63RoleFieldMode(base), "edit");
  assert.equal(v63RoleFieldMode({ ...base, canEdit: false }), "readonly");
  assert.equal(v63RoleFieldMode({ ...base, targetV63Role: "ceo" }), "ceoLocked");
  assert.equal(v63RoleFieldMode({ ...base, targetV63Role: "ceo", actorIsCeo: true }), "edit");
  assert.equal(v63RoleFieldMode({ ...base, targetAccountRole: "SYSTEM" }), "bot");
  assert.equal(v63RoleFieldMode({ ...base, canEdit: false, targetAccountRole: "SYSTEM" }), "bot");
});

test("máy chủ: setUserV63Role kiểm Admin / CEO trước luật chỉ-CEO và trước khi ghi", () => {
  const src = read("src/actions/v63-access.ts");
  const start = src.indexOf("export async function setUserV63Role(");
  const body = src.slice(start, src.indexOf("\n}\n", start));
  const editor = body.indexOf("assertV63RoleEditor(");
  assert.ok(editor > 0, "có kiểm Admin / CEO");
  assert.ok(editor < body.indexOf("assertCeoV63Change("), "kiểm trước luật chỉ-CEO");
  assert.ok(editor < body.indexOf("core.setV63Role("), "kiểm trước khi ghi");
  assert.doesNotMatch(body, /requirePermission\("roles\.manage"\)/, "không dựa vào quyền Sửa phân quyền");
});

test("AC4: câu lỗi và chữ của ô có bản vi / en", () => {
  const vi = JSON.parse(read("messages/vi.json"));
  const en = JSON.parse(read("messages/en.json"));
  assert.match(read("src/i18n/server-error-sources.ts"), new RegExp(`chiCeoAdminDoiVaiTroMoi: "${V63_ROLE_EDIT_DENIED}"`));
  assert.ok(vi.serverErrors.chiCeoAdminDoiVaiTroMoi);
  assert.ok(en.serverErrors.chiCeoAdminDoiVaiTroMoi);
  for (const role of ["ceo", "mgr", "staff", "fin", "ppl"]) {
    assert.ok(vi.common.v63Nav.role[role] && en.common.v63Nav.role[role], `tên vai ${role}`);
  }
  const keys = ["fieldV63Role", "v63RoleUnset", "v63RoleCeoOnly", "v63RoleReadonly", "v63RoleBot", "v63RoleUpdated"];
  for (const lang of [vi, en]) {
    const um = lang.components.users.userManagement;
    for (const k of keys) assert.ok(typeof um[k] === "string" && um[k].length > 0, k);
  }
});

test("AC6: file SQL gán CEO cho an.thien + file quay lui (chạy tay, chạy lại an toàn, ghi audit_log người làm trống)", () => {
  const up = read("prisma/sql/manual/2026-12-23-ogs219-gan-ceo-an-thien.sql");
  const down = read("prisma/sql/manual/2026-12-23-ogs219-gan-ceo-an-thien-rollback.sql");
  for (const sql of [up, down]) {
    assert.match(sql, /v_username\s+TEXT := 'an\.thien';/);
    assert.match(sql, /RAISE EXCEPTION 'OGS-219[^']*không thấy tài khoản/);
    assert.match(sql, /INSERT INTO "audit_log"[\s\S]*NULL, 'user\.v63_role\.set', 'user'/);
    assert.match(sql, /^BEGIN;$/m);
    assert.match(sql, /^COMMIT;$/m);
    assert.doesNotMatch(sql, /^\\/m, "không lệnh psql");
  }
  // Gán: chỉ khi chưa có vai V6.3 (chạy lần 2 không đổi gì), thêm role v63_ceo, in số CEO.
  assert.ok(up.indexOf("IF v_user.v63_role IS NOT NULL THEN") < up.indexOf('UPDATE "user"'), "chặn làm lại trước khi ghi");
  assert.match(up, /UPDATE "user" SET "v63_role" = 'ceo'/);
  assert.match(up, /INSERT INTO "user_role_assignment"[\s\S]*ON CONFLICT \("userId", "roleId"\) DO NOTHING/);
  assert.match(up, /'\{"v63Role": null\}'::jsonb, '\{"v63Role": "ceo"\}'::jsonb/);
  assert.match(up, /số CEO đang hoạt động/);
  // Quay lui: chỉ khi đang là CEO, gỡ v63_ceo, về Chưa gán.
  assert.ok(down.indexOf("IS DISTINCT FROM 'ceo'") < down.indexOf('UPDATE "user"'));
  assert.match(down, /DELETE FROM "user_role_assignment"[\s\S]*"key" = 'v63_ceo'/);
  assert.match(down, /UPDATE "user" SET "v63_role" = NULL/);
  assert.match(down, /'\{"v63Role": "ceo"\}'::jsonb, '\{"v63Role": null\}'::jsonb/);
});
