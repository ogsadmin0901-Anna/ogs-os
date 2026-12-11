import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// OGS-153: khoá Chờ duyệt → Xong phải nằm ở MỌI lối đổi trạng thái của việc (không đi vòng được). Test đọc mã nguồn — phần luật đã có
// test riêng ở task-review-model.test.ts.

const ROOT = join(__dirname, "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

function body(source: string, signature: string): string {
  const start = source.indexOf(signature);
  assert.ok(start >= 0, `không thấy ${signature}`);
  const next = source.indexOf("\nexport async function ", start + signature.length);
  const nextLocal = source.indexOf("\nasync function ", start + signature.length);
  const ends = [next, nextLocal].filter((i) => i > 0);
  return source.slice(start, ends.length ? Math.min(...ends) : undefined);
}

test("lõi updateWorkItem kiểm khoá duyệt theo Người duyệt ĐANG CÓ", () => {
  const src = read("src/actions/work-items.ts");
  const core = body(src, "async function applyWorkItemUpdate(");
  assert.match(core, /taskReviewLockErrorOf\(\{[\s\S]*?reviewerId: current\.reviewerId/);
  assert.match(body(src, "export async function updateWorkItem("), /return applyWorkItemUpdate\(/);
  // Lõi không export (file "use server" — export là thành endpoint bỏ qua quyền sửa).
  assert.doesNotMatch(src, /export async function applyWorkItemUpdate/);
});

test("đổi trạng thái hàng loạt và đồng bộ từ Bug cũng kiểm khoá duyệt", () => {
  assert.match(body(read("src/actions/work-items.ts"), "async function assertBulkStatusGate("), /taskReviewLockErrorOf\(/);
  assert.match(body(read("src/actions/bugs.ts"), "async function syncLinkedItemStatus("), /taskReviewLockErrorOf\(/);
});

test("Duyệt / Yêu cầu sửa: kiểm trước, chỉ ghi khi việc còn Chờ duyệt", () => {
  const decide = body(read("src/actions/work-items.ts"), "export async function decideTaskReview(");
  assert.match(decide, /prepareTaskDecision\(session, input\)/);
  assert.match(decide, /expectStatus: "IN_REVIEW"/);
});
