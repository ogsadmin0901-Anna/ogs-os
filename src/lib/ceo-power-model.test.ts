import { test } from "node:test";
import assert from "node:assert/strict";
import { ceoPowerAllows, isCeoCallerOf, scopeIsCeo } from "./ceo-power-model";
import { buildSpaceMembership, decideOwnedAccess, decideSpaceAccess, effectiveSpacePermissions } from "@/lib/space-decision";
import { workViewScopeOf } from "@/lib/tasks/work-view-model";

// OGS-374 — CEO V6.3 sửa / xoá Task, Project ở MỌI space (kể cả không là thành viên, kể cả HR & FIN). Vai khác giữ nguyên quyền.

const facts = (roleKeys: string[], isAdmin = false, isBot = false) =>
  workViewScopeOf({ userId: "u1", isAdmin, isBot, roleKeys, teamId: null, managedTeamIds: [] });

test("phạm vi xem đánh dấu CEO chỉ khi có vai CEO V6.3 — Admin không tự thành CEO, bot không", () => {
  assert.equal(scopeIsCeo(facts(["v63_ceo"])), true);
  assert.equal(scopeIsCeo(facts(["v63_ceo"], true)), true, "Admin có vai CEO V6.3 vẫn là CEO");
  assert.equal(scopeIsCeo(facts([], true)), false, "Admin không có vai CEO");
  assert.equal(scopeIsCeo(facts(["v63_mgr"])), false);
  assert.equal(scopeIsCeo(facts(["v63_fin"])), false);
  assert.equal(scopeIsCeo(facts(["v63_ceo"], false, true)), false, "bot");
});

test("người gọi là CEO: người thật bấm Web / app — agent / MCP / tài khoản SYSTEM không tính", () => {
  const scope = facts(["v63_ceo"]);
  assert.equal(isCeoCallerOf({ aiCaller: false, role: "MEMBER", scope }), true);
  assert.equal(isCeoCallerOf({ aiCaller: true, role: "MEMBER", scope }), false);
  assert.equal(isCeoCallerOf({ aiCaller: false, role: "SYSTEM", scope }), false);
  assert.equal(isCeoCallerOf({ aiCaller: false, role: "ADMIN", scope: facts([], true) }), false);
});

test("quyền CEO ở mọi space: xem space + sửa / xoá việc; không thêm tạo / quản trị / sprint / khách", () => {
  for (const level of ["read", "edit", "delete", "issue.edit", "issue.delete", "issue.edit_own", "issue.delete_own"] as const) {
    assert.equal(ceoPowerAllows(level), true, level);
  }
  for (const level of ["create", "manage", "issue.create", "space.manage", "sprint.manage", "customer.delete"] as const) {
    assert.equal(ceoPowerAllows(level), false, level);
  }
});

test("CEO không là thành viên space (kể cả HR & FIN): sửa / xoá việc được, quản trị space thì không", () => {
  const actor = { userId: "ceo", spaceId: "s-hrfin", isAdmin: false, membership: null, ceoPower: true };
  assert.equal(decideSpaceAccess(actor, "issue.edit"), true);
  assert.equal(decideSpaceAccess(actor, "issue.delete"), true);
  assert.equal(decideSpaceAccess(actor, "read"), true);
  assert.equal(decideSpaceAccess(actor, "space.manage"), false);
  assert.equal(decideSpaceAccess(actor, "issue.create"), false);
  assert.equal(decideOwnedAccess(actor, "delete", false), true, "việc của người khác");
  const perms = effectiveSpacePermissions(actor, "SCRUM");
  assert.ok(perms.includes("issue.edit") && perms.includes("issue.delete"));
  assert.ok(!perms.includes("space.manage"));
});

test("AC5: vai khác giữ nguyên — không phải thành viên không có quyền; Thành viên không xoá được việc người khác", () => {
  const outsider = { userId: "u", spaceId: "s", isAdmin: false, membership: null };
  assert.equal(decideSpaceAccess(outsider, "issue.edit"), false);
  assert.equal(decideSpaceAccess(outsider, "read"), false);
  const member = { userId: "u", spaceId: "s", isAdmin: false, membership: buildSpaceMembership("MEMBER", "SCRUM", null) };
  assert.equal(decideOwnedAccess(member, "delete", false), decideSpaceAccess({ ...member }, "issue.delete"));
  assert.equal(decideSpaceAccess({ ...member, ceoPower: false }, "issue.delete"), decideSpaceAccess(member, "issue.delete"));
});
