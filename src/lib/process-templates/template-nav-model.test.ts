import { test } from "node:test";
import assert from "node:assert/strict";
import { ECOM_LAUNCH_TEMPLATE_NAME, ECOM_OPS_TEMPLATE_NAME } from "@/lib/ecom-ops/ecom-ops-model";
import { editableTemplateKeyOf } from "./template-edit-model";
import { backHrefWithTemplate, preselectedTemplate, processTemplateEditHref, templateBackParam } from "./template-nav-model";

// OGS-433 — nút "Sửa mẫu" ở màn Áp mẫu việc: tra khoá mẫu, đường quay lại chỉ trong Ogs OS, chọn sẵn mẫu vừa sửa khi quay về.

const APPLY = "/spaces/s1/customers/apply-template?source=ecommerce";

test("editableTemplateKeyOf: 2 mẫu E-commerce → ops / launch; mẫu khác → null (không hiện nút)", () => {
  assert.equal(editableTemplateKeyOf(ECOM_OPS_TEMPLATE_NAME), "ops");
  assert.equal(editableTemplateKeyOf(ECOM_LAUNCH_TEMPLATE_NAME), "launch");
  for (const name of ["UGC · Vận hành", "Social · Vận hành", "Cross-border · Vận hành", "E-commerce · Vận hành tuần & sale", "", null, undefined]) {
    assert.equal(editableTemplateKeyOf(name), null, String(name));
  }
});

test("templateBackParam: chỉ nhận đường dẫn trong Ogs OS", () => {
  assert.equal(templateBackParam(APPLY), APPLY);
  assert.equal(templateBackParam([APPLY, "/x"]), APPLY);
  for (const bad of ["https://evil.example/x", "//evil.example/x", "/\\evil.example", "javascript:alert(1)", "spaces/s1", "/a b", "", undefined, null, 1]) {
    assert.equal(templateBackParam(bad), null, String(bad));
  }
});

test("processTemplateEditHref: đúng mẫu + đường quay lại (mã hoá), bỏ đường quay lại lạ", () => {
  assert.equal(processTemplateEditHref("launch"), "/ceo/process-templates?mau=launch");
  const href = processTemplateEditHref("ops", APPLY);
  const url = new URL(href, "https://os.local");
  assert.equal(url.pathname, "/ceo/process-templates");
  assert.equal(url.searchParams.get("mau"), "ops");
  assert.equal(url.searchParams.get("back"), APPLY);
  assert.equal(processTemplateEditHref("ops", "https://evil.example"), "/ceo/process-templates?mau=ops");
  assert.equal(processTemplateEditHref("ops", "//evil.example"), "/ceo/process-templates?mau=ops");
});

test("backHrefWithTemplate: giữ nguồn, thêm / thay mẫu vừa sửa", () => {
  assert.equal(backHrefWithTemplate(APPLY, "ops"), `${APPLY}&mau=ops`);
  assert.equal(backHrefWithTemplate(`${APPLY}&mau=launch`, "ops"), `${APPLY}&mau=ops`);
  assert.equal(backHrefWithTemplate("/spaces/s1/customers/apply-template", "launch"), "/spaces/s1/customers/apply-template?mau=launch");
  assert.equal(backHrefWithTemplate(`${APPLY}#x`, "launch"), `${APPLY}&mau=launch#x`);
});

test("preselectedTemplate: chỉ nhận mẫu có trong danh sách của nguồn; lạ → null (mẫu đầu như cũ)", () => {
  const list = [
    { versionId: "v-l", name: ECOM_LAUNCH_TEMPLATE_NAME },
    { versionId: "v-o", name: ECOM_OPS_TEMPLATE_NAME },
  ];
  assert.equal(preselectedTemplate(list, "ops")?.versionId, "v-o");
  assert.equal(preselectedTemplate(list, ["launch"])?.versionId, "v-l");
  assert.equal(preselectedTemplate(list, "ugc"), null);
  assert.equal(preselectedTemplate(list, undefined), null);
  assert.equal(preselectedTemplate([{ versionId: "v-u", name: "UGC · Vận hành" }], "ops"), null);
});
