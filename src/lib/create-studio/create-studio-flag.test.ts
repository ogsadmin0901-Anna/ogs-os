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

test("OGS-369: cờ chip Others mặc định tắt, chỉ 1 / true / on / yes là bật", () => {
  assert.equal(isTaskOthersOn({}), false);
  assert.equal(isTaskOthersOn({ CREATE_STUDIO_TASK_OTHERS: "0" }), false);
  assert.equal(isTaskOthersOn({ CREATE_STUDIO_TASK_OTHERS: " On " }), true);
  assert.equal(isTaskOthersOn({ CREATE_STUDIO_TASK_OTHERS: "1" }), true);
});
