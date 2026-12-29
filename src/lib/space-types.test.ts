import { test } from "node:test";
import assert from "node:assert/strict";
import { CREATABLE_SPACE_TYPES, creatableSpaceTypes, hasProjectsSpaceType, isCreatableSpaceType, isSimpleSpaceType, isSimpleTemplateOn } from "./space-types";

test("OGS-355: mẫu thứ 4 Đơn giản (SIMPLE) tạo được; 3 mẫu cũ giữ nguyên thứ tự", () => {
  assert.deepEqual([...CREATABLE_SPACE_TYPES], ["SCRUM", "CRM", "HR_FIN", "SIMPLE"]);
  assert.ok(isCreatableSpaceType("SIMPLE"));
  assert.ok(!isCreatableSpaceType("DISCOVERY"));
  assert.ok(isSimpleSpaceType("SIMPLE"));
  assert.ok(!isSimpleSpaceType("CRM"));
  // Không có mục Dự án.
  assert.equal(hasProjectsSpaceType("SIMPLE"), false);
});

test("OGS-355: cờ quay lui SPACE_TEMPLATE_SIMPLE — mặc định bật, 0 / false / off / no ẩn mẫu Đơn giản", () => {
  assert.equal(isSimpleTemplateOn({}), true);
  assert.equal(isSimpleTemplateOn({ SPACE_TEMPLATE_SIMPLE: "1" }), true);
  for (const v of ["0", "false", " OFF ", "no"]) assert.equal(isSimpleTemplateOn({ SPACE_TEMPLATE_SIMPLE: v }), false, v);
  assert.deepEqual(creatableSpaceTypes({}), ["SCRUM", "CRM", "HR_FIN", "SIMPLE"]);
  assert.deepEqual(creatableSpaceTypes({ SPACE_TEMPLATE_SIMPLE: "0" }), ["SCRUM", "CRM", "HR_FIN"]);
});
