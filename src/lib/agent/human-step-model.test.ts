// node:test — chạy: npx tsx --test src/lib/agent/human-step-model.test.ts
// Bước người / người được chỉ định của quy trình linh động (docs/superpowers/specs/2026-11-20-workflow-flexible-steps-design.md mục 4, 8):
// chữ bình luận + chip, luật ai bấm được (canApproveCode + người chỉ định), "Việc chờ bạn", đọc bình luận kết quả bước agent tự thêm.
import { test } from "node:test";
import assert from "node:assert/strict";
import { AI_STATES } from "./pipeline";
import { RETURN_LABEL, humanStepDoneComment, humanStepReturnComment, pointerChipText } from "./human-step-model";
import { pipelineChip } from "./pipeline-chip";
import { canApproveCode, type CodeApprovalFacts } from "./code-review-rule";
import { checkHeader, parseCodeReview } from "./code-review-view";
import { parseOutcome } from "./live-model";
import { roleNeededAt } from "./pending";
import {
  codeReviewResponsible,
  humanStepNoticeMessage,
  humanStepNoticeTitle,
  waitingSummaryTitle,
  waitingTotal,
  type CodeReviewFacts,
  type WaitingPerson,
} from "../waiting/waiting-model";

test("bình luận Xong / Trả lại", () => {
  assert.equal(humanStepDoneComment("Người test tay", "Bình", null), "✅ Người test tay — xong (Bình)");
  assert.equal(humanStepDoneComment("Deploy dev", "An", "  đã deploy  "), "✅ Deploy dev — xong (An)\nđã deploy");
  assert.equal(humanStepReturnComment("Người test tay", "dev", " nút lệch "), "↩️ Trả lại cho Dev — Người test tay: nút lệch");
  assert.equal(humanStepReturnComment("Người test tay", "po", "sai yêu cầu"), "↩️ Trả lại cho PO — Người test tay: sai yêu cầu");
  assert.equal(RETURN_LABEL.po, "PO sửa lại yêu cầu");
});

test("chip 2 trạng thái chung: tên bước + ai làm; thiếu bước → chữ mặc định", () => {
  assert.equal(pointerChipText(AI_STATES.HUMAN_STEP, { title: "Người test tay", doerName: "Bình" }), "Chờ Bình — Người test tay");
  assert.equal(pointerChipText(AI_STATES.AGENT_STEP, { title: "Marketing duyệt nội dung", role: "uiux" }), "Agent UI/UX — Marketing duyệt nội dung");
  assert.equal(pointerChipText(AI_STATES.REVIEW, { title: "x" }), null);
  assert.equal(pipelineChip(AI_STATES.HUMAN_STEP, null, { title: "Deploy dev", doerName: "An" })?.text, "Chờ An — Deploy dev");
  assert.equal(pipelineChip(AI_STATES.HUMAN_STEP, null)?.text, "Chờ người làm bước");
  assert.equal(pipelineChip(AI_STATES.AGENT_STEP, null, null)?.text, "Agent làm bước thêm");
});

// ---------- Ai bấm được (owner Q1 = THAY) ----------

const base: CodeApprovalFacts = { userId: "u_x", isSystemAdmin: false, isBot: false, projectOwnerId: "u_pic", reporterId: "u_rep", managerIds: ["u_mgr"] };

test("canApproveCode + người chỉ định: CHỈ người đó + admin; người phụ trách / PIC không bấm được nữa; bot không bao giờ", () => {
  const assigned = { ...base, assignedApproverId: "u_binh" };
  assert.equal(canApproveCode({ ...assigned, userId: "u_binh" }), true);
  assert.equal(canApproveCode({ ...assigned, userId: "u_mgr" }), false, "người phụ trách bị thay");
  assert.equal(canApproveCode({ ...assigned, userId: "u_pic" }), false);
  assert.equal(canApproveCode({ ...assigned, userId: "u_admin", isSystemAdmin: true }), true);
  assert.equal(canApproveCode({ ...assigned, userId: "u_binh", isBot: true }), false);
  // Không chỉ định (hoặc người đó đã khoá → server truyền null) → luật cũ.
  assert.equal(canApproveCode({ ...base, assignedApproverId: null, userId: "u_mgr" }), true);
  assert.equal(canApproveCode({ ...base, userId: "u_binh" }), false);
});

const person = (id: string, extra: Partial<WaitingPerson> = {}): WaitingPerson => ({ id, isAgent: false, isAdmin: false, ...extra });
const facts: CodeReviewFacts = { managers: [person("u_mgr")], projectOwner: person("u_pic"), reporter: person("u_rep"), assignee: null, actorId: null };

test("người phải làm (thông báo + Việc chờ bạn): người chỉ định trước; trùng người vừa đổi → không báo; không chỉ định → luật cũ", () => {
  assert.equal(codeReviewResponsible({ ...facts, designatedId: "u_binh" }), "u_binh");
  assert.equal(codeReviewResponsible({ ...facts, designatedId: "u_binh", actorId: "u_binh" }), null);
  assert.equal(codeReviewResponsible({ ...facts, designatedId: null }), "u_mgr");
  assert.equal(codeReviewResponsible(facts), "u_mgr");
});

test("thông báo bước người + nhắc hằng ngày có nhóm bước chờ bạn", () => {
  // OGS-331: mã TASK (việc con: TASK của việc cha + tên việc con), không có mã → chỉ tên — không bao giờ khoá KEY-n.
  assert.equal(humanStepNoticeTitle({ code: "TASK-0012", name: "Trang đăng nhập", sub: false }, "Người test tay"), "TASK-0012 chờ bạn: Người test tay — Trang đăng nhập");
  assert.equal(humanStepNoticeTitle({ code: "TASK-0012", name: "Nút quên mật khẩu", sub: true }, "Người test tay"), "TASK-0012 chờ bạn: Người test tay — Nút quên mật khẩu");
  assert.equal(humanStepNoticeTitle({ code: null, name: "Trang đăng nhập", sub: false }, "Người test tay"), "Chờ bạn: Người test tay — Trang đăng nhập");
  assert.equal(humanStepNoticeMessage("\n Mở bản dev \n\n Thử 3 trình duyệt \n Ghi lỗi"), "Mở bản dev\nThử 3 trình duyệt");
  assert.match(humanStepNoticeMessage(""), /bấm “Xong”/);
  const counts = { codeReview: 1, humanSteps: 3, needsHuman: 0, planProposals: 0 };
  assert.equal(waitingTotal(counts), 4);
  assert.equal(waitingSummaryTitle(counts), "Bạn có 4 việc đang chờ: 1 duyệt code · 3 bước chờ bạn");
  assert.equal(waitingSummaryTitle({ codeReview: 0, needsHuman: 1, planProposals: 0 }), "Bạn có 1 việc đang chờ: 1 cần người");
});

// ---------- /pending ----------

test("roleNeededAt: bước agent tự thêm → vai của bước; bước người → không bot nào; trạng thái khác như roleNeeded", () => {
  assert.equal(roleNeededAt(AI_STATES.AGENT_STEP, null, "uiux"), "uiux");
  assert.equal(roleNeededAt(AI_STATES.AGENT_STEP, null, null), null);
  assert.equal(roleNeededAt(AI_STATES.HUMAN_STEP, { isBot: false, text: "ok" }, null), null);
  assert.equal(roleNeededAt(AI_STATES.REVIEW, null, null), "review");
  // Người Trả lại về Dev (bình luận người) → Dev làm tiếp.
  assert.equal(roleNeededAt(AI_STATES.CODING, { isBot: false, text: "↩️ Trả lại cho Dev — Người test tay: nút lệch" }, null), "dev");
  // Trả lại cho PO (ai:dev-cho-tra-loi, bình luận người mới nhất) → PO làm tiếp.
  assert.equal(roleNeededAt(AI_STATES.DEV_BLOCKED, { isBot: false, text: "↩️ Trả lại cho PO — Người test tay: sai yêu cầu" }, null), "pm");
  // Bot bước agent tự thêm trả về Dev ("🤖 UIUX-AI · “Tên” · TRẢ VỀ") → Dev làm tiếp.
  assert.equal(roleNeededAt(AI_STATES.CODING, { isBot: true, text: "🤖 UIUX-AI · “Marketing duyệt” · TRẢ VỀ · KEY-12" }, null), "dev");
});

// ---------- Bình luận kết quả bước agent tự thêm (bộ chạy: "🤖 UIUX-AI · “<tên>” · ĐẠT · KEY-12") ----------

test("đọc dòng đầu bình luận kết quả: bước dựng sẵn / bước tự thêm (tên trong ngoặc kép cong)", () => {
  assert.deepEqual(checkHeader("🤖 UIUX-AI · ĐẠT · KEY-12\nnội dung"), { stepTitle: null, kind: "ĐẠT" });
  assert.deepEqual(checkHeader("🤖 UIUX-AI · “Marketing duyệt nội dung” · TRẢ VỀ · KEY-12"), { stepTitle: "Marketing duyệt nội dung", kind: "TRẢ VỀ" });
  assert.deepEqual(parseOutcome("🤖 UIUX-AI · “Marketing duyệt nội dung” · ĐẠT · KEY-12"), { kind: "passed", label: "Kiểm đạt", code: "KEY-12" });
  assert.deepEqual(parseOutcome("🤖 TEST-AI · “Người máy test” · TRẢ VỀ · KEY-3"), { kind: "returned", label: "Trả về để sửa", code: "KEY-3" });
  assert.equal(parseOutcome("🤖 UIUX-AI · ĐẠT · KEY-12")?.kind, "passed");
});

test("khối Duyệt code: kết quả bước tự thêm KHÔNG đè dòng bước dựng sẵn cùng vai; có dòng riêng theo tên bước", () => {
  const t = (min: number) => new Date(Date.UTC(2026, 10, 20, 0, min));
  const c = (text: string, at: number) => ({ text, authorIsBot: true, createdAt: t(at) });
  const parsed = parseCodeReview(
    [
      c("🤖 DEV-AI · HOÀN THÀNH · KEY-1\nPR (o/r): https://github.com/o/r/pull/1", 0),
      c("🤖 UIUX-AI · ĐẠT · KEY-1\ngiao diện ổn", 5),
      c("🤖 UIUX-AI · “Marketing duyệt” · TRẢ VỀ · KEY-1\nsai chữ", 6),
      c("🤖 UIUX-AI · “Marketing duyệt” · ĐẠT · KEY-1\nổn", 9),
    ],
    [],
  );
  assert.equal(parsed.checks.find((x) => x.role === "uiux")?.text, "🤖 UIUX-AI · ĐẠT · KEY-1\ngiao diện ổn");
  assert.deepEqual(parsed.stepChecks.map((x) => [x.role, x.title, checkHeader(x.text).kind]), [["uiux", "Marketing duyệt", "ĐẠT"]]);
});
