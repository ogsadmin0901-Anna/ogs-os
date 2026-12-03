import { test } from "node:test";
import assert from "node:assert/strict";
import { AI_STATE_LIST } from "./pipeline";
import { htmlToText, markdownToHtml } from "./markdown";
import {
  isMergeConflictReturn,
  lastDevComment,
  MERGE_CONFLICT_HINT,
  MERGE_CONFLICT_TEXT,
  mergeConflictDetails,
  mergeConflictOf,
  PIPELINE_CHIP_TEXT,
  pipelineChip,
  type DevCommentInput,
} from "./pipeline-chip";

const t = (min: number) => new Date(Date.UTC(2026, 10, 17, 8, min));
const bot = (text: string, min: number): DevCommentInput => ({ text, authorIsBot: true, createdAt: t(min) });
const human = (text: string, min: number): DevCommentInput => ({ text, authorIsBot: false, createdAt: t(min) });

/** Bình luận gộp hỏng như bộ chạy ghi (arena-agent dev-merge.ts notMergedBody + fastFallbackNote). */
const MERGE_BACK = [
  "🤖 DEV-AI · CẦN CẬP NHẬT NHÁNH · EXC-12",
  "",
  "Chưa gộp — Dev cập nhật nhánh `ai/EXC-12` (bộ chạy gộp nhánh dev vào nhánh trước lượt sửa, Claude giải xung đột nếu có) rồi đi lại vòng kiểm Review → Tester → chờ duyệt code.",
  "",
  "- Arena-Billiard/arena-qms: PR #7 xung đột với nhánh dev `develop`",
  "",
  "Đã gộp: Arena-Billiard/arena-agent → main: PR #3 (squash) — commit abc1234",
  "",
  "Không gộp nhanh được (bộ chạy chỉ tự gộp khi xung đột giải được bằng cách giữ dòng có sẵn ở 2 phía VÀ lệnh kiểm qua): xung đột ở src/a.ts, src/b.tsx",
].join("\n");

test("pipelineChip: mọi trạng thái có chữ ngắn; Xong xanh, Cần người đỏ, còn lại trung tính", () => {
  for (const s of AI_STATE_LIST) assert.ok(PIPELINE_CHIP_TEXT[s].text.length > 0, s);
  assert.deepEqual(pipelineChip("ai:xong", null), { text: "Xong", tone: "success", hint: "AI: Xong — đã gộp code / người xác nhận" });
  assert.equal(pipelineChip("ai:can-nguoi", null)?.tone, "danger");
  assert.equal(pipelineChip("ai:cho-uiux", null)?.text, "Chờ UI/UX");
  assert.equal(pipelineChip("ai:dang-code", null)?.text, "Đang code");
});

test("pipelineChip: không có trạng thái / tên lạ → null", () => {
  assert.equal(pipelineChip(null, null), null);
  assert.equal(pipelineChip(undefined, MERGE_BACK), null);
  assert.equal(pipelineChip("ai:la", null), null);
});

test("pipelineChip: đang code + bình luận Dev mới nhất là CẦN CẬP NHẬT NHÁNH → 'Đang giải xung đột khi gộp' (cam)", () => {
  assert.deepEqual(pipelineChip("ai:dang-code", MERGE_BACK), { text: MERGE_CONFLICT_TEXT, tone: "warn", hint: MERGE_CONFLICT_HINT });
  // Bước khác (đã giải xong, đang kiểm lại) → chip của bước đó.
  assert.equal(pipelineChip("ai:cho-review", MERGE_BACK)?.text, "Chờ Review");
  // Bình luận Dev khác → đang code thường.
  assert.equal(pipelineChip("ai:dang-code", "🤖 DEV-AI · HOÀN THÀNH · EXC-12\nPR: x")?.text, "Đang code");
  assert.equal(isMergeConflictReturn("ai:dang-code", "  " + MERGE_BACK), true);
  assert.equal(isMergeConflictReturn("ai:dang-code", "Ghi chú: 🤖 DEV-AI · CẦN CẬP NHẬT NHÁNH"), false);
});

test("lastDevComment: bỏ ĐANG SỬA / câu hỏi / đã nhận / người / vai khác — Dev bắt đầu giải xung đột vẫn giữ chip", () => {
  const comments = [
    bot("🤖 DEV-AI · HOÀN THÀNH · EXC-12\nPR: https://github.com/a/b/pull/7", 1),
    bot("🤖 TEST-AI · ĐẠT · EXC-12", 2),
    human("✅ Duyệt code — gộp vào nhánh dev", 3),
    bot(MERGE_BACK, 4),
    bot("🤖 AI · ĐÃ NHẬN · EXC-12 — bắt đầu", 5),
    bot("🤖 DEV-AI · ĐANG SỬA · EXC-12\ndev-1 nhận sửa 1 góp ý", 6),
    bot("🤖 DEV-AI · CÂU HỎI → PM-AI · EXC-12\nhỏi", 7),
    bot("🤖 REVIEW-AI · TRẢ VỀ · EXC-12", 8),
    human("🤖 DEV-AI · HOÀN THÀNH · giả", 9),
  ];
  // Thứ tự đầu vào tuỳ ý.
  assert.equal(lastDevComment([...comments].reverse()), MERGE_BACK);
  assert.equal(pipelineChip("ai:dang-code", lastDevComment(comments))?.text, MERGE_CONFLICT_TEXT);
  // Dev sửa xong → ĐÃ SỬA là mới nhất → hết ca xung đột.
  const fixed = [...comments, bot("🤖 DEV-AI · ĐÃ SỬA · EXC-12\nPR: x", 10)];
  assert.match(lastDevComment(fixed) ?? "", /ĐÃ SỬA/);
  assert.equal(isMergeConflictReturn("ai:dang-code", lastDevComment(fixed)), false);
  assert.equal(lastDevComment([]), null);
});

test("mergeConflictDetails: tối đa 3 dòng lý do, bỏ tiêu đề / câu mở đầu / Đã gộp / gạch đầu dòng / dấu code", () => {
  assert.deepEqual(mergeConflictDetails(MERGE_BACK), [
    "Arena-Billiard/arena-qms: PR #7 xung đột với nhánh dev develop",
    "Không gộp nhanh được: xung đột ở src/a.ts, src/b.tsx",
  ]);
  const many = ["🤖 DEV-AI · CẦN CẬP NHẬT NHÁNH · X-1", "", "- a", "- b", "- c", "- d"].join("\n");
  assert.deepEqual(mergeConflictDetails(many), ["a", "b", "c"]);
  const long = mergeConflictDetails(`🤖 DEV-AI · CẦN CẬP NHẬT NHÁNH · X-1\n${"x".repeat(400)}`)[0];
  assert.equal(long.length, 160);
  assert.ok(long.endsWith("…"));
  assert.deepEqual(mergeConflictDetails("🤖 DEV-AI · CẦN CẬP NHẬT NHÁNH · X-1"), []);
});

test("mergeConflictDetails: bình luận lưu qua API (markdown → HTML → chữ) vẫn đọc được", () => {
  const text = htmlToText(markdownToHtml(MERGE_BACK));
  assert.equal(isMergeConflictReturn("ai:dang-code", text), true);
  assert.deepEqual(mergeConflictDetails(text), [
    "Arena-Billiard/arena-qms: PR #7 xung đột với nhánh dev develop",
    "Không gộp nhanh được: xung đột ở src/a.ts, src/b.tsx",
  ]);
});

test("mergeConflictOf: chỉ ca gộp hỏng mới có lý do", () => {
  assert.deepEqual(mergeConflictOf("ai:dang-code", MERGE_BACK), { details: mergeConflictDetails(MERGE_BACK) });
  assert.equal(mergeConflictOf("ai:dang-code", null), null);
  assert.equal(mergeConflictOf("ai:dang-code", "🤖 DEV-AI · HOÀN THÀNH · EXC-12"), null);
  assert.equal(mergeConflictOf("ai:cho-duyet-code", MERGE_BACK), null);
});
