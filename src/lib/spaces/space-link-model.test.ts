import { test } from "node:test";
import assert from "node:assert/strict";
import { movedProjectHref, projectIdOfPath } from "./space-link-model";

test("id dự án lấy từ đường dẫn /spaces/<id>/projects/<P>", () => {
  assert.equal(projectIdOfPath("/spaces/s1/projects/p1"), "p1");
  assert.equal(projectIdOfPath("/spaces/s1/projects/p1/"), "p1");
  assert.equal(projectIdOfPath("/spaces/s1/projects"), null);
  assert.equal(projectIdOfPath("/spaces/s1"), null);
  assert.equal(projectIdOfPath("/spaces/s1/customers/c1"), null);
  assert.equal(projectIdOfPath("/spaces/s1/projects/%E0%A4%A"), null);
});

test("dự án đã chuyển sang space người xem vào được → chuyển tới trang dự án ở space mới (giữ query)", () => {
  const base = { linkSpaceId: "ogs", projectId: "p1", projectSpaceId: "clients", canOpenProjectSpace: true };
  assert.equal(movedProjectHref(base), "/spaces/clients/projects/p1");
  assert.equal(movedProjectHref({ ...base, search: "?tab=plan" }), "/spaces/clients/projects/p1?tab=plan");
  assert.equal(movedProjectHref({ ...base, search: "tab=plan" }), "/spaces/clients/projects/p1?tab=plan");
  assert.equal(movedProjectHref({ ...base, search: "?" }), "/spaces/clients/projects/p1");
});

test("không vào được space mới / dự án không còn / dự án vẫn ở space trên link → trang báo chung", () => {
  const base = { linkSpaceId: "ogs", projectId: "p1", projectSpaceId: "clients", canOpenProjectSpace: true };
  assert.equal(movedProjectHref({ ...base, canOpenProjectSpace: false }), null);
  assert.equal(movedProjectHref({ ...base, projectSpaceId: null }), null);
  assert.equal(movedProjectHref({ ...base, projectSpaceId: "ogs" }), null);
});
