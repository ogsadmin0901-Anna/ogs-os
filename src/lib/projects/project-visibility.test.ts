import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canViewProject,
  lockedProjectMemberIds,
  PROJECT_MEMBER_CREATOR_LOCKED,
  PROJECT_MEMBER_OWNER_LOCKED,
  projectMemberIds,
  projectMemberRemovalError,
  projectVisibleWhere,
  toProjectVisibility,
  type ProjectViewFacts,
  type ProjectViewer,
} from "./project-visibility";

const PRIVATE: ProjectViewFacts = { visibility: "PRIVATE", ownerId: "pic", createdById: "a", plannerId: "bot", memberIds: ["b"] };
const viewer = (userId: string, extra: Partial<ProjectViewer> = {}): ProjectViewer => ({
  userId,
  isSystemAdmin: false,
  canManageSpace: false,
  ...extra,
});

test("canViewProject: dự án Công khai — mọi thành viên space xem được", () => {
  assert.equal(canViewProject({ ...PRIVATE, visibility: "PUBLIC" }, viewer("c")), true);
});

test("canViewProject: dự án Riêng tư — thành viên thường ngoài danh sách không xem được", () => {
  assert.equal(canViewProject(PRIVATE, viewer("c")), false);
});

test("canViewProject: dự án Riêng tư — người tham gia, PIC, người tạo, Agent lên plan xem được", () => {
  for (const id of ["b", "pic", "a", "bot"]) assert.equal(canViewProject(PRIVATE, viewer(id)), true, id);
});

test("canViewProject: dự án Riêng tư — Owner / Quản lý space và ADMIN xem được dù không có tên", () => {
  assert.equal(canViewProject(PRIVATE, viewer("c", { canManageSpace: true })), true);
  assert.equal(canViewProject(PRIVATE, viewer("c", { isSystemAdmin: true })), true);
});

test("canViewProject: PIC / người tạo trống không làm người lạ xem được", () => {
  const facts: ProjectViewFacts = { visibility: "PRIVATE", ownerId: null, createdById: null, plannerId: null, memberIds: [] };
  assert.equal(canViewProject(facts, viewer("")), false);
  assert.equal(canViewProject(facts, viewer("c")), false);
});

test("toProjectVisibility: giá trị lạ / thiếu coi là Công khai (dự án cũ)", () => {
  assert.equal(toProjectVisibility(undefined), "PUBLIC");
  assert.equal(toProjectVisibility("private"), "PUBLIC");
  assert.equal(toProjectVisibility("PRIVATE"), "PRIVATE");
});

test("projectVisibleWhere: gồm Công khai + người liên quan; thêm space quản lý khi có", () => {
  const plain = projectVisibleWhere("c", []);
  assert.deepEqual(plain, {
    OR: [
      { visibility: "PUBLIC" },
      { ownerId: "c" },
      { createdById: "c" },
      { plannerId: "c" },
      { members: { some: { userId: "c" } } },
    ],
  });
  const managed = projectVisibleWhere("c", ["s1"]);
  assert.deepEqual(managed.OR?.at(-1), { spaceId: { in: ["s1"] } });
});

test("projectMemberIds: luôn thêm PIC + người tạo, bỏ trùng / rỗng, giữ thứ tự chọn", () => {
  assert.deepEqual(projectMemberIds(["b", " b ", "", "pic"], "pic", "a"), ["b", "pic", "a"]);
  assert.deepEqual(projectMemberIds([], null, undefined), []);
});

test("projectMemberIds: đổi PIC — PIC mới được thêm, PIC cũ còn trong danh sách thì ở lại", () => {
  assert.deepEqual(projectMemberIds(["old-pic", "b"], "new-pic", "a"), ["old-pic", "b", "new-pic", "a"]);
});

test("lockedProjectMemberIds: PIC trùng người tạo chỉ tính 1 lần", () => {
  assert.deepEqual(lockedProjectMemberIds("a", "a"), ["a"]);
  assert.deepEqual(lockedProjectMemberIds(null, "a"), ["a"]);
});

test("projectMemberRemovalError: gỡ được người tham gia thường; PIC và người tạo bị chặn (EXC-1829)", () => {
  assert.equal(projectMemberRemovalError("b", "c", "a"), null);
  assert.equal(projectMemberRemovalError("c", "c", "a"), PROJECT_MEMBER_OWNER_LOCKED);
  assert.equal(projectMemberRemovalError("a", "c", "a"), PROJECT_MEMBER_CREATOR_LOCKED);
  // PIC trùng người tạo → báo theo PIC.
  assert.equal(projectMemberRemovalError("a", "a", "a"), PROJECT_MEMBER_OWNER_LOCKED);
});

test("projectMemberRemovalError: dự án chưa có PIC / người tạo không chặn ai; id có khoảng trắng vẫn bị chặn", () => {
  assert.equal(projectMemberRemovalError("b", null, null), null);
  assert.equal(projectMemberRemovalError("b", undefined, ""), null);
  assert.equal(projectMemberRemovalError(" c ", "c", null), PROJECT_MEMBER_OWNER_LOCKED);
});

test("projectMemberRemovalError: khớp đúng danh sách khoá của hộp Sửa dự án (lockedProjectMemberIds)", () => {
  const locked = lockedProjectMemberIds("c", "a");
  for (const id of ["a", "b", "c", "d"]) assert.equal(projectMemberRemovalError(id, "c", "a") !== null, locked.includes(id));
});

test("canViewProject (EXC-1829 AC1): dự án Riêng tư — người vừa bị gỡ không còn xem được; dự án Công khai vẫn xem được", () => {
  const viewer: ProjectViewer = { userId: "b", isSystemAdmin: false, canManageSpace: false };
  const before: ProjectViewFacts = { visibility: "PRIVATE", ownerId: "c", createdById: "a", plannerId: null, memberIds: ["a", "b", "c"] };
  const after: ProjectViewFacts = { ...before, memberIds: ["a", "c"] };
  assert.equal(canViewProject(before, viewer), true);
  assert.equal(canViewProject(after, viewer), false);
  assert.equal(canViewProject({ ...after, visibility: "PUBLIC" }, viewer), true);
});
