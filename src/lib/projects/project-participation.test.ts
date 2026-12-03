// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/lib/projects/project-participation.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canDeleteProjectAs,
  canEditProjectAs,
  isMyProject,
  projectItemCountsAsOwn,
  projectItemIdsIn,
  projectPeopleIds,
  projectPeopleList,
  type ProjectPeople,
  type ProjectRightFlags,
} from "./project-participation";

const P: ProjectPeople = { ownerId: "pic", createdById: "tao", memberIds: ["tg"] };
const MEMBER: ProjectRightFlags = { canEdit: false, canEditOwn: true, canDelete: false, canDeleteOwn: true };
const VIEWER: ProjectRightFlags = { canEdit: false, canEditOwn: false, canDelete: false, canDeleteOwn: false };
const MANAGER: ProjectRightFlags = { canEdit: true, canEditOwn: true, canDelete: true, canDeleteOwn: true };

test("isMyProject: PIC, người tạo, người tham gia → Của tôi; người khác thì không", () => {
  for (const id of ["pic", "tao", "tg"]) assert.equal(isMyProject(P, id), true, id);
  assert.equal(isMyProject(P, "khac"), false);
  assert.equal(isMyProject(P, ""), false);
  assert.equal(isMyProject({ ownerId: null, createdById: null, memberIds: [] }, ""), false);
});

test("canEditProjectAs: người tham gia (người thật) sửa được dự án như PIC / người tạo", () => {
  for (const id of ["pic", "tao", "tg"]) assert.equal(canEditProjectAs(MEMBER, id, P, true), true, id);
  assert.equal(canEditProjectAs(MEMBER, "khac", P, true), false);
});

test("canEditProjectAs: bot có tên trong người tham gia KHÔNG được thêm quyền; bot là PIC / người tạo giữ như cũ", () => {
  assert.equal(canEditProjectAs(MEMBER, "tg", P, false), false);
  assert.equal(canEditProjectAs(MEMBER, "pic", P, false), true);
  assert.equal(canEditProjectAs(MEMBER, "tao", P, false), true);
});

test("canEditProjectAs: Người xem (không có quyền sửa việc của mình) không sửa được dù có tên; Quản lý / Owner sửa mọi dự án", () => {
  assert.equal(canEditProjectAs(VIEWER, "tg", P, true), false);
  assert.equal(canEditProjectAs(VIEWER, "pic", P, true), false);
  assert.equal(canEditProjectAs(MANAGER, "khac", P, false), true);
});

test("canDeleteProjectAs: xoá CẢ dự án = PIC (người thật) / người tạo / Owner, Quản lý — người tham gia thì không", () => {
  assert.equal(canDeleteProjectAs(MEMBER, "tao", P, true), true);
  assert.equal(canDeleteProjectAs(MEMBER, "pic", P, true), true);
  assert.equal(canDeleteProjectAs(MEMBER, "tg", P, true), false);
  assert.equal(canDeleteProjectAs(MEMBER, "khac", P, true), false);
  assert.equal(canDeleteProjectAs(MANAGER, "khac", P, true), true);
});

test("canDeleteProjectAs: bot là PIC không được xoá dự án; người tạo là bot giữ như cũ; Người xem không xoá được", () => {
  assert.equal(canDeleteProjectAs(MEMBER, "pic", P, false), false);
  assert.equal(canDeleteProjectAs(MEMBER, "tao", P, false), true);
  assert.equal(canDeleteProjectAs(VIEWER, "tao", P, true), false);
});

test("projectItemCountsAsOwn: việc trong dự án tính là 'của mình' với PIC / người tạo / người tham gia là người thật", () => {
  for (const id of ["pic", "tao", "tg"]) assert.equal(projectItemCountsAsOwn(P, id, true), true, id);
  assert.equal(projectItemCountsAsOwn(P, "khac", true), false);
  for (const id of ["pic", "tao", "tg"]) assert.equal(projectItemCountsAsOwn(P, id, false), false, `bot ${id}`);
});

test("projectItemIdsIn: epic của dự án + việc con trực tiếp của epic đó; việc ngoài dự án thì không", () => {
  const items = [
    { id: "epic1", parentId: null },
    { id: "us1", parentId: "epic1" },
    { id: "us2", parentId: "epic-khac" },
    { id: "epic-khac", parentId: null },
  ];
  assert.deepEqual([...projectItemIdsIn(items, new Set(["epic1"]))].sort(), ["epic1", "us1"]);
  assert.deepEqual([...projectItemIdsIn(items, new Set())], []);
});

test("canEditProjectAs (EXC-1829): quyền gỡ người tham gia = quyền sửa dự án — người ngoài dự án, Người xem, bot tham gia bị chặn", () => {
  for (const id of ["pic", "tao", "tg"]) assert.equal(canEditProjectAs(MEMBER, id, P, true), true, id);
  assert.equal(canEditProjectAs(MANAGER, "khac", P, false), true);
  assert.equal(canEditProjectAs(MEMBER, "khac", P, true), false);
  assert.equal(canEditProjectAs(VIEWER, "tg", P, true), false);
  assert.equal(canEditProjectAs(MEMBER, "tg", P, false), false);
  // Đã bị gỡ khỏi danh sách → mất quyền sửa đi theo tên.
  assert.equal(canEditProjectAs(MEMBER, "tg", { ...P, memberIds: [] }, true), false);
});

test("projectPeopleIds: PIC, người tạo, rồi người tham gia — không trùng, bỏ trống", () => {
  assert.deepEqual(projectPeopleIds({ ownerId: "a", createdById: "b", memberIds: [] }), ["a", "b"]);
  assert.deepEqual(projectPeopleIds({ ownerId: "a", createdById: "a", memberIds: ["c", "a", "b"] }), ["a", "c", "b"]);
  assert.deepEqual(projectPeopleIds({ ownerId: null, createdById: null, memberIds: [] }), []);
});

test("projectPeopleList: dự án cũ chưa lưu ai vẫn hiện PIC + người tạo", () => {
  const a = { id: "a", name: "A" };
  const b = { id: "b", name: "B" };
  const c = { id: "c", name: "C" };
  assert.deepEqual(projectPeopleList(a, b, []), [a, b]);
  assert.deepEqual(projectPeopleList(null, a, [c, a]), [a, c]);
  assert.deepEqual(projectPeopleList(null, null, []), []);
});
