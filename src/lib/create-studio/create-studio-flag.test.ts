import { test } from "node:test";
import assert from "node:assert/strict";
import { createStudioEnvName, isCreateStudioOn, isTaskOthersOn } from "./create-studio-flag";

test("tên biến môi trường theo form", () => {
  assert.equal(createStudioEnvName("client"), "CREATE_STUDIO_CLIENT");
  assert.equal(createStudioEnvName("meeting"), "CREATE_STUDIO_MEETING");
});

test("mặc định bật khi không khai biến", () => {
  assert.equal(isCreateStudioOn("client", {}), true);
});

test("chỉ 0 / false / off / no là tắt (không phân biệt hoa thường, bỏ khoảng trắng)", () => {
  for (const v of ["0", "false", "OFF", " No "]) assert.equal(isCreateStudioOn("client", { CREATE_STUDIO_CLIENT: v }), false, v);
  for (const v of ["1", "true", "on", "", "yes"]) assert.equal(isCreateStudioOn("client", { CREATE_STUDIO_CLIENT: v }), true, v);
});

test("cờ từng form tách riêng", () => {
  const env = { CREATE_STUDIO_CLIENT: "0" };
  assert.equal(isCreateStudioOn("client", env), false);
  assert.equal(isCreateStudioOn("project", env), true);
});

test("OGS-384: cờ chip General mặc định bật, chỉ 0 / false / off / no là tắt", () => {
  assert.equal(isTaskOthersOn({}), true);
  for (const v of ["0", "false", " OFF ", "No"]) assert.equal(isTaskOthersOn({ CREATE_STUDIO_TASK_OTHERS: v }), false, v);
  for (const v of ["1", "true", " On ", "yes", ""]) assert.equal(isTaskOthersOn({ CREATE_STUDIO_TASK_OTHERS: v }), true, v);
});

test("OGS-384: cờ chip General tách riêng cờ form Tạo việc", () => {
  assert.equal(isTaskOthersOn({ CREATE_STUDIO_TASK: "0" }), true);
  assert.equal(isTaskOthersOn({ CREATE_STUDIO_TASK_OTHERS: "0" }), false);
});
