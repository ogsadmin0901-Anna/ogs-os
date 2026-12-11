import { test } from "node:test";
import assert from "node:assert/strict";
import { availableScopes, teamDepartmentIds, teamMemberUserIds, type ScopeDepartment, type ScopeEmployee } from "./my-work-scope-model";
import { isMyWorkScope } from "./my-work-types";

test("availableScopes: Nhân viên chỉ Của tôi, Trưởng phòng thêm Team, người xem được mọi việc (Admin / CEO) thêm Toàn công ty", () => {
  assert.deepEqual(availableScopes({ isTeamHead: false, canViewCompany: false }), ["mine"]);
  assert.deepEqual(availableScopes({ isTeamHead: true, canViewCompany: false }), ["mine", "team"]);
  assert.deepEqual(availableScopes({ isTeamHead: false, canViewCompany: true }), ["mine", "company"]);
  assert.deepEqual(availableScopes({ isTeamHead: true, canViewCompany: true }), ["mine", "team", "company"]);
});

test("isMyWorkScope: chỉ nhận 3 giá trị", () => {
  assert.equal(isMyWorkScope("team"), true);
  assert.equal(isMyWorkScope("all"), false);
  assert.equal(isMyWorkScope(null), false);
});

const DEPTS: ScopeDepartment[] = [
  { id: "root", parentId: null, headUserId: "ceo" },
  { id: "tech", parentId: "root", headUserId: "u-head" },
  { id: "fe", parentId: "tech", headUserId: "u-fe" },
  { id: "be", parentId: "tech", headUserId: null },
  { id: "sales", parentId: "root", headUserId: "u-sales" },
];

test("teamDepartmentIds: phòng làm Trưởng phòng + phòng con, không lên phòng cha", () => {
  assert.deepEqual([...teamDepartmentIds(DEPTS, "u-head")].sort(), ["be", "fe", "tech"]);
  assert.deepEqual([...teamDepartmentIds(DEPTS, "u-fe")], ["fe"]);
  assert.equal(teamDepartmentIds(DEPTS, "nobody").size, 0);
});

test("teamMemberUserIds: thành viên chính + kiêm nhiệm, bỏ người nghỉ việc / chưa có tài khoản", () => {
  const employees: ScopeEmployee[] = [
    { userId: "u-head", status: "ACTIVE", departmentId: "tech", secondaryDepartmentIds: ["sales"] },
    { userId: "a", status: "ACTIVE", departmentId: "fe", secondaryDepartmentIds: [] },
    { userId: "b", status: "PROBATION", departmentId: "sales", secondaryDepartmentIds: ["be"] },
    { userId: "c", status: "RESIGNED", departmentId: "fe", secondaryDepartmentIds: [] },
    { userId: null, status: "ACTIVE", departmentId: "fe", secondaryDepartmentIds: [] },
    { userId: "d", status: "ACTIVE", departmentId: "sales", secondaryDepartmentIds: [] },
  ];
  const team = teamDepartmentIds(DEPTS, "u-head");
  assert.deepEqual(teamMemberUserIds(team, employees).sort(), ["a", "b", "u-head"]);
});

test("Trưởng phòng kiêm nhiệm phòng khác: chỉ phòng mình làm Trưởng phòng mới là team", () => {
  // u-head kiêm nhiệm Sales nhưng không làm Trưởng phòng Sales → người của Sales (d) không thuộc team.
  const employees: ScopeEmployee[] = [
    { userId: "u-head", status: "ACTIVE", departmentId: "tech", secondaryDepartmentIds: ["sales"] },
    { userId: "d", status: "ACTIVE", departmentId: "sales", secondaryDepartmentIds: [] },
  ];
  assert.deepEqual(teamMemberUserIds(teamDepartmentIds(DEPTS, "u-head"), employees), ["u-head"]);
});
