import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// OGS-153 / OGS-172: khoá Chờ duyệt → Hoàn thành phải nằm ở MỌI lối đổi trạng thái của việc (không đi vòng được). Test đọc mã nguồn —
// phần luật đã có test riêng ở task-approval-model.test.ts.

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

test("lõi updateWorkItem kiểm khoá duyệt theo người làm ĐANG CÓ, giữ cả luật HR & FIN", () => {
  const src = read("src/actions/work-items.ts");
  const core = body(src, "async function applyWorkItemUpdate(");
  assert.match(core, /taskReviewLockErrorOf\(\{[\s\S]*?assigneeId: current\.assigneeId/);
  assert.match(core, /assertHrFinPeopleChange\(/);
  assert.match(core, /recordDirectCeoApproval\(/);
  assert.match(body(src, "export async function updateWorkItem("), /return applyWorkItemUpdate\(/);
  // Lõi không export (file "use server" — export là thành endpoint bỏ qua quyền sửa).
  assert.doesNotMatch(src, /export async function applyWorkItemUpdate/);
});

test("đổi trạng thái hàng loạt và đồng bộ từ Bug cũng kiểm khoá duyệt + luật HR & FIN", () => {
  const bulk = body(read("src/actions/work-items.ts"), "async function assertBulkStatusGate(");
  assert.match(bulk, /taskReviewLockErrorOf\(/);
  assert.match(bulk, /approval: \{/);
  const sync = body(read("src/actions/bugs.ts"), "async function syncLinkedItemStatus(");
  assert.match(sync, /taskReviewLockErrorOf\(/);
  assert.match(sync, /recordDirectCeoApproval\(/);
});

test("Duyệt / Trả sửa: ghi dòng duyệt trong khoá, chỉ đổi trạng thái khi việc còn Chờ duyệt, lỗi thì bỏ dòng", () => {
  const decide = body(read("src/actions/work-items.ts"), "export async function decideTaskReview(");
  assert.match(decide, /prepareTaskDecision\(session, input\)/);
  assert.match(decide, /expectStatus: "IN_REVIEW"/);
  assert.match(decide, /undoTaskDecision\(prepared\)/);
});
