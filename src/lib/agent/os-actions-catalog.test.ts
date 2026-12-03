import { test } from "node:test";
import assert from "node:assert/strict";
import { OS_ACTIONS, OS_MODULE_DOCS } from "./os-actions.generated";
import { OS_DOC_HINTS, searchOsActions } from "./os-actions-model";
import { issueMessage } from "@/lib/validations/goal";

const byId = new Map(OS_ACTIONS.map((a) => [a.id, a]));

test("gợi ý OS_DOC_HINTS trỏ đúng chức năng có trong danh mục và đã ghép vào chú thích", () => {
  for (const [id, hint] of Object.entries(OS_DOC_HINTS)) {
    const a = byId.get(id);
    assert.ok(a, `thiếu ${id} trong danh mục (chạy npm run gen:agent-actions)`);
    assert.ok(a.doc.startsWith(hint.slice(0, 40)), id);
  }
});

test("tìm chức năng theo tiếng Việt: tạo công việc ra createWorkItem", () => {
  const top = (q: string) => searchOsActions(OS_ACTIONS, OS_MODULE_DOCS, q, { limit: 5 }).map((a) => a.id);
  assert.ok(top("tạo công việc").includes("work-items#createWorkItem"));
});

test("issueMessage: câu mặc định của Zod kèm tên trường; câu tiếng Việt giữ nguyên", () => {
  assert.equal(issueMessage({ message: "Invalid input: expected string, received undefined", path: ["items", 0, "skuId"] }), "Dữ liệu không hợp lệ (trường items.0.skuId): Invalid input: expected string, received undefined");
  assert.equal(issueMessage({ message: "Chọn quỹ", path: ["fundAccountId"] }), "Dữ liệu không hợp lệ: Chọn quỹ");
  assert.equal(issueMessage(undefined), "Dữ liệu không hợp lệ");
});
