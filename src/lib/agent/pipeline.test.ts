import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AI_STATES,
  AI_STATE_LIST,
  AI_STATE_META,
  HUMAN_ONLY_EDGES,
  RESUME_STATES,
  canTransition,
  currentAiState,
  isApprovalText,
  isAiLabelName,
  isAiState,
  isHumanOnlyEdge,
  needsHumanDoneComment,
  parseTaskCode,
  stuckResumeBlockReason,
} from "./pipeline";
import { roleNeeded } from "./pending";

test("luồng chính đi được từ đầu đến Chờ test", () => {
  const path = [AI_STATES.NEW, AI_STATES.ANALYZING, AI_STATES.SPEC_REVIEW, AI_STATES.SPEC_READY, AI_STATES.CODING, AI_STATES.TESTING];
  for (let i = 0; i + 1 < path.length; i++) assert.equal(canTransition(path[i], path[i + 1]), true, `${path[i]} → ${path[i + 1]}`);
});

test("không nhảy cóc: Mới → Spec sẵn sàng, Phân tích → Code bị chặn", () => {
  assert.equal(canTransition(AI_STATES.NEW, AI_STATES.SPEC_READY), false);
  assert.equal(canTransition(AI_STATES.ANALYZING, AI_STATES.CODING), false);
  assert.equal(canTransition(AI_STATES.SPEC_REVIEW, AI_STATES.CODING), false);
});

test("vòng hỏi — trả lời của PM-AI và DEV-AI quay lại được", () => {
  assert.equal(canTransition(AI_STATES.ANALYZING, AI_STATES.NEEDS_CLARIFICATION), true);
  assert.equal(canTransition(AI_STATES.NEEDS_CLARIFICATION, AI_STATES.ANALYZING), true);
  assert.equal(canTransition(AI_STATES.CODING, AI_STATES.DEV_BLOCKED), true);
  assert.equal(canTransition(AI_STATES.DEV_BLOCKED, AI_STATES.CODING), true);
  assert.equal(canTransition(AI_STATES.TESTING, AI_STATES.CODING), true);
});

test("bị kẹt: từ trạng thái nào cũng vào Cần người", () => {
  for (const s of AI_STATE_LIST) assert.equal(canTransition(s, AI_STATES.NEEDS_HUMAN), s !== AI_STATES.NEEDS_HUMAN);
  assert.equal(canTransition(null, AI_STATES.NEEDS_HUMAN), true);
});

test("thoát Cần người: chỉ quay lại phân tích / spec sẵn sàng / code / chờ test / chờ duyệt code / bước tự thêm (cần bình luận của người — kiểm ở transitionTask)", () => {
  assert.deepEqual(
    [...RESUME_STATES].sort(),
    [
      AI_STATES.ANALYZING,
      AI_STATES.SPEC_READY,
      AI_STATES.CODING,
      AI_STATES.TESTING,
      AI_STATES.CODE_REVIEW,
      AI_STATES.HUMAN_STEP,
      AI_STATES.AGENT_STEP,
    ].sort(),
  );
  for (const s of AI_STATE_LIST) assert.equal(canTransition(AI_STATES.NEEDS_HUMAN, s), RESUME_STATES.includes(s), s);
  // không nhảy thẳng sang Xong / Mới
  assert.equal(canTransition(AI_STATES.NEEDS_HUMAN, AI_STATES.DONE), false);
  assert.equal(canTransition(AI_STATES.NEEDS_HUMAN, AI_STATES.NEW), false);
});

test("task chưa có nhãn chỉ vào được Mới", () => {
  assert.equal(canTransition(null, AI_STATES.NEW), true);
  assert.equal(canTransition(null, AI_STATES.CODING), false);
});

test("currentAiState bỏ qua nhãn thường, nhiều nhãn ai:* lấy cái tiến xa nhất", () => {
  assert.equal(currentAiState(["bug", "ui"]), null);
  assert.equal(currentAiState(["bug", "ai:dang-code"]), "ai:dang-code");
  assert.equal(currentAiState(["ai:moi", "ai:cho-test"]), "ai:cho-test");
  assert.equal(isAiState("ai:moi"), true);
  assert.equal(isAiState("ai:khac"), false);
});

test("parseTaskCode", () => {
  assert.deepEqual(parseTaskCode("exec-24"), { key: "EXEC", number: 24 });
  assert.deepEqual(parseTaskCode(" QMSDEV-28 "), { key: "QMSDEV", number: 28 });
  assert.equal(parseTaskCode("24"), null);
  assert.equal(parseTaskCode("A-B"), null);
  assert.equal(parseTaskCode("X-1; drop"), null);
});

test("isApprovalText", () => {
  assert.equal(isApprovalText("DUYỆT SPEC"), true);
  assert.equal(isApprovalText("ok, duyệt  spec nhé"), true);
  assert.equal(isApprovalText("Chưa duyệt, sửa mục 3"), false);
});

test("token tự chốt spec: đi thẳng Phân tích → Spec sẵn sàng; token thường thì không", () => {
  assert.equal(canTransition(AI_STATES.ANALYZING, AI_STATES.SPEC_READY), false);
  assert.equal(canTransition(AI_STATES.ANALYZING, AI_STATES.SPEC_READY, { autoApproveSpec: true }), true);
  // chỉ mở đúng cạnh đó — không mở đường tắt khác
  assert.equal(canTransition(AI_STATES.NEW, AI_STATES.SPEC_READY, { autoApproveSpec: true }), false);
  assert.equal(canTransition(AI_STATES.CODING, AI_STATES.SPEC_READY, { autoApproveSpec: true }), false);
});

test("spec đã chốt quay lại phân tích được khi có người nêu ý kiến", () => {
  assert.equal(canTransition(AI_STATES.SPEC_READY, AI_STATES.ANALYZING), true);
});

test("ai:xong: chỉ tới được từ chờ test; xong rồi mà có lỗi mới → code lại", () => {
  assert.equal(canTransition(AI_STATES.TESTING, AI_STATES.DONE), true);
  assert.equal(canTransition(AI_STATES.CODING, AI_STATES.DONE), false);
  assert.equal(canTransition(AI_STATES.SPEC_READY, AI_STATES.DONE), false);
  assert.equal(canTransition(AI_STATES.DONE, AI_STATES.CODING), true);
  assert.equal(canTransition(AI_STATES.DONE, AI_STATES.NEW), false);
  assert.equal(currentAiState(["ai:cho-test", "ai:xong"]), AI_STATES.DONE);
});

test("có PR → qua các agent kiểm: Review → UI/UX → Kiểm thử → Chờ test", () => {
  const path = [AI_STATES.CODING, AI_STATES.REVIEW, AI_STATES.UIUX, AI_STATES.QA, AI_STATES.TESTING];
  for (let i = 0; i + 1 < path.length; i++) assert.equal(canTransition(path[i], path[i + 1]), true, `${path[i]} → ${path[i + 1]}`);
  // space chưa có agent kiểm: vẫn đi thẳng Code → Chờ test như cũ
  assert.equal(canTransition(AI_STATES.CODING, AI_STATES.TESTING), true);
});

test("US không có giao diện: Review đi thẳng sang Kiểm thử (bỏ UI/UX)", () => {
  assert.equal(canTransition(AI_STATES.REVIEW, AI_STATES.QA), true);
});

test("agent kiểm chưa đạt → trả về DEV-AI (đang code); bị kẹt → cần người", () => {
  for (const s of [AI_STATES.REVIEW, AI_STATES.UIUX, AI_STATES.QA]) {
    assert.equal(canTransition(s, AI_STATES.CODING), true, `${s} → code`);
    assert.equal(canTransition(s, AI_STATES.NEEDS_HUMAN), true, `${s} → cần người`);
  }
});

test("các bước kiểm không nhảy cóc / không tự xong", () => {
  // Review / UI/UX không bỏ qua Tester để sang Chờ test
  assert.equal(canTransition(AI_STATES.REVIEW, AI_STATES.TESTING), false);
  assert.equal(canTransition(AI_STATES.UIUX, AI_STATES.TESTING), false);
  // không đi ngược trong chuỗi kiểm
  assert.equal(canTransition(AI_STATES.UIUX, AI_STATES.REVIEW), false);
  assert.equal(canTransition(AI_STATES.QA, AI_STATES.REVIEW), false);
  assert.equal(canTransition(AI_STATES.QA, AI_STATES.UIUX), false);
  // ai:xong vẫn chỉ tới từ Chờ test (người xác nhận)
  for (const s of [AI_STATES.REVIEW, AI_STATES.UIUX, AI_STATES.QA]) assert.equal(canTransition(s, AI_STATES.DONE), false, `${s} → xong`);
  // chưa có PR thì không vào được bước kiểm
  assert.equal(canTransition(AI_STATES.SPEC_READY, AI_STATES.REVIEW), false);
  assert.equal(canTransition(null, AI_STATES.REVIEW), false);
});

test("luật cũ giữ nguyên: thoát Cần người không vào thẳng bước kiểm", () => {
  for (const s of [AI_STATES.REVIEW, AI_STATES.UIUX, AI_STATES.QA]) {
    assert.equal(canTransition(AI_STATES.NEEDS_HUMAN, s), false, `cần người → ${s}`);
    assert.equal(RESUME_STATES.includes(s), false);
  }
});

test("currentAiState: nhãn kiểm đứng sau đang code, trước chờ test", () => {
  assert.equal(currentAiState(["ai:dang-code", "ai:cho-review"]), AI_STATES.REVIEW);
  assert.equal(currentAiState(["ai:cho-kiem-thu", "ai:cho-test"]), AI_STATES.TESTING);
  assert.equal(isAiState("ai:cho-uiux"), true);
});

test("giao thẳng (luồng 2): chưa có nhãn → Đang code chỉ khi server đặt directAssign", () => {
  assert.equal(canTransition(null, AI_STATES.CODING), false);
  assert.equal(canTransition(null, AI_STATES.CODING, { directAssign: true }), true);
  // chưa có nhãn → Mới vẫn như cũ
  assert.equal(canTransition(null, AI_STATES.NEW), true);
  assert.equal(canTransition(null, AI_STATES.NEW, { directAssign: true }), true);
  // directAssign chỉ mở đúng cạnh null → Đang code
  assert.equal(canTransition(null, AI_STATES.SPEC_READY, { directAssign: true }), false);
  assert.equal(canTransition(null, AI_STATES.TESTING, { directAssign: true }), false);
  assert.equal(canTransition(AI_STATES.NEW, AI_STATES.CODING, { directAssign: true }), false);
  assert.equal(canTransition(AI_STATES.ANALYZING, AI_STATES.CODING, { directAssign: true }), false);
});

test("duyệt code: 2 trạng thái mới, đúng tên / màu, ai:xong đổi tên", () => {
  assert.equal(AI_STATES.CODE_REVIEW, "ai:cho-duyet-code");
  assert.equal(AI_STATES.MERGING, "ai:dang-gop");
  assert.deepEqual(AI_STATE_META["ai:cho-duyet-code"], { title: "Chờ PIC duyệt code", color: "#0d9488" });
  assert.deepEqual(AI_STATE_META["ai:dang-gop"], { title: "Đang gộp code vào nhánh dev", color: "#0891b2" });
  assert.equal(AI_STATE_META["ai:xong"].title, "Xong — đã gộp code / người xác nhận");
  assert.equal(isAiState("ai:cho-duyet-code"), true);
  assert.equal(isAiState("ai:dang-gop"), true);
});

test("duyệt code: Tester đạt → chờ duyệt code (vẫn giữ đường chờ test cho US không nhánh)", () => {
  assert.equal(canTransition("ai:cho-kiem-thu", "ai:cho-duyet-code"), true);
  assert.equal(canTransition(AI_STATES.QA, AI_STATES.TESTING), true);
  assert.equal(canTransition(AI_STATES.QA, AI_STATES.CODING), true);
});

test("duyệt code: chờ duyệt code chỉ sang đang gộp / đang code (+ cần người), không tự xong", () => {
  assert.equal(canTransition("ai:cho-duyet-code", "ai:xong"), false);
  assert.equal(canTransition(AI_STATES.CODE_REVIEW, AI_STATES.MERGING), true);
  assert.equal(canTransition(AI_STATES.CODE_REVIEW, AI_STATES.CODING), true);
  assert.equal(canTransition(AI_STATES.CODE_REVIEW, AI_STATES.NEEDS_HUMAN), true);
  assert.equal(canTransition(AI_STATES.CODE_REVIEW, AI_STATES.TESTING), false);
});

test("đang gộp → xong / đang code / chờ duyệt code; chỉ tới đang gộp từ chờ duyệt code", () => {
  for (const to of [AI_STATES.DONE, AI_STATES.CODING, AI_STATES.CODE_REVIEW, AI_STATES.NEEDS_HUMAN]) {
    assert.equal(canTransition(AI_STATES.MERGING, to), true, `đang gộp → ${to}`);
  }
  for (const from of AI_STATE_LIST) assert.equal(canTransition(from, AI_STATES.MERGING), from === AI_STATES.CODE_REVIEW, `${from} → đang gộp`);
  assert.equal(canTransition(null, AI_STATES.MERGING), false);
  assert.equal(canTransition(null, AI_STATES.MERGING, { directAssign: true, autoApproveSpec: true }), false);
  assert.equal(canTransition(AI_STATES.NEEDS_HUMAN, AI_STATES.MERGING), false);
});

test("cạnh chỉ người: chờ duyệt code → đang gộp / đang code; bot chỉ được báo kẹt", () => {
  assert.deepEqual(
    HUMAN_ONLY_EDGES.map((e) => `${e.from}>${e.to}`).sort(),
    ["ai:cho-duyet-code>ai:dang-code", "ai:cho-duyet-code>ai:dang-gop"],
  );
  assert.equal(isHumanOnlyEdge(AI_STATES.CODE_REVIEW, AI_STATES.MERGING), true);
  assert.equal(isHumanOnlyEdge(AI_STATES.CODE_REVIEW, AI_STATES.CODING), true);
  // ai:xong từ chờ duyệt code cũng là việc của người (403, không phải 409)
  assert.equal(isHumanOnlyEdge(AI_STATES.CODE_REVIEW, AI_STATES.DONE), true);
  assert.equal(isHumanOnlyEdge(AI_STATES.CODE_REVIEW, AI_STATES.NEEDS_HUMAN), false);
  assert.equal(isHumanOnlyEdge(AI_STATES.MERGING, AI_STATES.DONE), false);
  assert.equal(isHumanOnlyEdge(AI_STATES.MERGING, AI_STATES.CODING), false);
  assert.equal(isHumanOnlyEdge(AI_STATES.QA, AI_STATES.CODE_REVIEW), false);
  assert.equal(isHumanOnlyEdge(null, AI_STATES.CODING), false);
});

test("ai:xong cần bình luận NGƯỜI xác nhận — trừ khi đang gộp (PIC đã bấm Duyệt code)", () => {
  assert.equal(needsHumanDoneComment(AI_STATES.TESTING, AI_STATES.DONE), true);
  assert.equal(needsHumanDoneComment(AI_STATES.CODE_REVIEW, AI_STATES.DONE), true);
  assert.equal(needsHumanDoneComment(null, AI_STATES.DONE), true);
  assert.equal(needsHumanDoneComment(AI_STATES.MERGING, AI_STATES.DONE), false);
  assert.equal(needsHumanDoneComment(AI_STATES.TESTING, AI_STATES.CODING), false);
});

test("roleNeeded: chờ duyệt code → không bot nào; đang gộp → dev", () => {
  const human = { isBot: false, text: "ok" };
  const bot = { isBot: true, text: "🤖 TEST-AI · ĐẠT" };
  for (const last of [null, human, bot]) {
    assert.equal(roleNeeded(AI_STATES.CODE_REVIEW, last), null);
    assert.equal(roleNeeded(AI_STATES.MERGING, last), "dev");
  }
});

test("currentAiState: chờ duyệt code / đang gộp đứng sau chờ test, trước xong", () => {
  assert.equal(currentAiState(["ai:cho-test", "ai:cho-duyet-code"]), AI_STATES.CODE_REVIEW);
  assert.equal(currentAiState(["ai:cho-duyet-code", "ai:dang-gop"]), AI_STATES.MERGING);
  assert.equal(currentAiState(["ai:dang-gop", "ai:xong"]), AI_STATES.DONE);
});

test("isAiLabelName: nhãn dây chuyền không tạo / gắn tay được — bỏ khoảng trắng, hoa thường, full-width", () => {
  for (const name of ["ai:dang-gop", "  ai:dang-gop ", "AI:dang-gop", "Ai:xong", "ai:", "ａｉ：dang-gop", "ai:nhan-tu-che"]) {
    assert.equal(isAiLabelName(name), true, name);
  }
  for (const name of ["bug", "ui", "ai", "ai-dang-gop", "dai:x", "a i:x", ""]) assert.equal(isAiLabelName(name), false, name);
});

test("nhận mục Discovery (adoptDiscovery): chưa có nhãn → Spec sẵn sàng chỉ khi server đặt cờ", () => {
  assert.equal(canTransition(null, AI_STATES.SPEC_READY), false);
  assert.equal(canTransition(null, AI_STATES.SPEC_READY, { adoptDiscovery: true }), true);
  // Cờ chỉ mở đúng cạnh null → Spec sẵn sàng
  assert.equal(canTransition(null, AI_STATES.CODING, { adoptDiscovery: true }), false);
  assert.equal(canTransition(null, AI_STATES.MERGING, { adoptDiscovery: true }), false);
  assert.equal(canTransition(AI_STATES.NEW, AI_STATES.SPEC_READY, { adoptDiscovery: true }), false);
  assert.equal(canTransition(null, AI_STATES.NEW, { adoptDiscovery: true }), true);
});

test("kẹt lúc Chờ duyệt code / Đang gộp: làm tiếp chỉ về Chờ duyệt code, không đi đường Chờ test → Xong", () => {
  for (const stuckFrom of [AI_STATES.CODE_REVIEW, AI_STATES.MERGING]) {
    assert.equal(stuckResumeBlockReason(stuckFrom, AI_STATES.CODE_REVIEW), null, `${stuckFrom} → cho-duyet-code`);
    for (const to of RESUME_STATES.filter((s) => s !== AI_STATES.CODE_REVIEW)) {
      const reason = stuckResumeBlockReason(stuckFrom, to);
      assert.ok(reason, `${stuckFrom} → ${to} phải bị chặn`);
      assert.match(reason, /Chờ PIC duyệt code/);
    }
  }
});

test("kẹt từ bước khác / không rõ bước kẹt: làm tiếp như cũ (kể cả về Chờ test)", () => {
  for (const stuckFrom of [AI_STATES.TESTING, AI_STATES.QA, AI_STATES.CODING, AI_STATES.REVIEW, null, undefined]) {
    for (const to of RESUME_STATES) assert.equal(stuckResumeBlockReason(stuckFrom, to), null, `${String(stuckFrom)} → ${to}`);
  }
});

test("bỏ qua Tester (skipTester — server đặt khi runTester = false): Review / UI/UX đi thẳng sang Chờ duyệt code", () => {
  // Không bỏ qua → như cũ: không nhảy sang Chờ duyệt code.
  assert.equal(canTransition(AI_STATES.REVIEW, AI_STATES.CODE_REVIEW), false);
  assert.equal(canTransition(AI_STATES.UIUX, AI_STATES.CODE_REVIEW), false);
  assert.equal(canTransition(AI_STATES.REVIEW, AI_STATES.CODE_REVIEW, { skipTester: false }), false);
  // Bỏ qua Tester → thêm đúng 2 cạnh.
  assert.equal(canTransition(AI_STATES.REVIEW, AI_STATES.CODE_REVIEW, { skipTester: true }), true);
  assert.equal(canTransition(AI_STATES.UIUX, AI_STATES.CODE_REVIEW, { skipTester: true }), true);
  // Không mở cạnh nào khác tới Chờ duyệt code / Chờ test / Xong.
  for (const s of [null, AI_STATES.NEW, AI_STATES.SPEC_READY, AI_STATES.CODING, AI_STATES.DEV_BLOCKED, AI_STATES.TESTING]) {
    assert.equal(canTransition(s, AI_STATES.CODE_REVIEW, { skipTester: true }), false, `${s} → chờ duyệt code`);
  }
  for (const s of [AI_STATES.REVIEW, AI_STATES.UIUX]) {
    assert.equal(canTransition(s, AI_STATES.TESTING, { skipTester: true }), false, `${s} → chờ test`);
    assert.equal(canTransition(s, AI_STATES.DONE, { skipTester: true }), false, `${s} → xong`);
  }
  // Cạnh cũ vẫn còn khi bỏ qua Tester.
  assert.equal(canTransition(AI_STATES.REVIEW, AI_STATES.QA, { skipTester: true }), true);
  assert.equal(canTransition(AI_STATES.REVIEW, AI_STATES.UIUX, { skipTester: true }), true);
  assert.equal(canTransition(AI_STATES.UIUX, AI_STATES.CODING, { skipTester: true }), true);
});

test("workflowEdge (server đặt khi quy trình tắt các bước giữa / người duyệt): mở cạnh đang xét", () => {
  assert.equal(canTransition(AI_STATES.CODING, AI_STATES.QA), false);
  assert.equal(canTransition(AI_STATES.CODING, AI_STATES.QA, { workflowEdge: true }), true);
  assert.equal(canTransition(AI_STATES.QA, AI_STATES.MERGING, { workflowEdge: true }), true);
  assert.equal(canTransition(AI_STATES.QA, AI_STATES.DONE, { workflowEdge: true }), true);
  // Rời Chờ duyệt code: server chỉ đặt workflowEdge khi quy trình của việc tắt người duyệt (workflow-model.ts).
  assert.equal(canTransition(AI_STATES.CODE_REVIEW, AI_STATES.DONE), false);
  assert.equal(canTransition(AI_STATES.CODE_REVIEW, AI_STATES.DONE, { workflowEdge: true }), true);
  assert.equal(canTransition(null, AI_STATES.CODING, { workflowEdge: true }), false);
  assert.equal(canTransition(AI_STATES.QA, AI_STATES.MERGING, { workflowEdge: false }), false);
});

// ---------- Bước tự thêm của quy trình (2026-11-20) ----------

test("2 trạng thái chung: bước agent → Chưa đạt về Dev; bước người → chỉ người, Trả lại về Dev / PO", () => {
  assert.equal(canTransition(AI_STATES.AGENT_STEP, AI_STATES.CODING), true);
  assert.equal(canTransition(AI_STATES.AGENT_STEP, AI_STATES.DONE), false, "đi tới chỉ qua workflowEdge (bước kế OS tính)");
  assert.equal(canTransition(AI_STATES.AGENT_STEP, AI_STATES.CODE_REVIEW), false);
  assert.equal(canTransition(AI_STATES.HUMAN_STEP, AI_STATES.CODING), true);
  assert.equal(canTransition(AI_STATES.HUMAN_STEP, AI_STATES.DEV_BLOCKED), true, "Trả lại cho PO");
  assert.equal(canTransition(AI_STATES.HUMAN_STEP, AI_STATES.ANALYZING), false);
  assert.equal(canTransition(AI_STATES.HUMAN_STEP, AI_STATES.MERGING), false);
  for (const to of AI_STATE_LIST) {
    const expected = to !== AI_STATES.HUMAN_STEP && to !== AI_STATES.NEEDS_HUMAN;
    assert.equal(isHumanOnlyEdge(AI_STATES.HUMAN_STEP, to), expected, `ai:cho-nguoi → ${to}`);
  }
  assert.equal(isHumanOnlyEdge(AI_STATES.AGENT_STEP, AI_STATES.CODING), false);
  // Nhãn trạng thái chung không nhận qua nhãn thường.
  assert.equal(isAiState("ai:cho-nguoi"), true);
  assert.equal(isAiState("ai:cho-buoc-agent"), true);
});

test("vá bảo mật: kẹt từ bước tự thêm → làm tiếp CHỈ về đúng bước đó hoặc lùi về Dev / PO (không nhảy qua bước người)", () => {
  for (const stuck of [AI_STATES.HUMAN_STEP, AI_STATES.AGENT_STEP]) {
    assert.equal(stuckResumeBlockReason(stuck, stuck), null);
    assert.equal(stuckResumeBlockReason(stuck, AI_STATES.CODING), null);
    assert.equal(stuckResumeBlockReason(stuck, AI_STATES.ANALYZING), null);
    for (const to of [AI_STATES.TESTING, AI_STATES.CODE_REVIEW, AI_STATES.SPEC_READY]) {
      assert.match(stuckResumeBlockReason(stuck, to) ?? "", /chỉ làm tiếp về đúng bước đó/, `${stuck} → ${to}`);
    }
  }
  assert.match(stuckResumeBlockReason(AI_STATES.HUMAN_STEP, AI_STATES.AGENT_STEP) ?? "", /đúng bước đó/);
  assert.match(stuckResumeBlockReason(AI_STATES.AGENT_STEP, AI_STATES.HUMAN_STEP) ?? "", /đúng bước đó/);
  // Kẹt từ bước khác: luật cũ.
  assert.equal(stuckResumeBlockReason(AI_STATES.CODING, AI_STATES.TESTING), null);
  assert.equal(stuckResumeBlockReason(undefined, AI_STATES.TESTING), null);
});

test("currentAiState: 2 trạng thái chung đứng sau Đang gộp, trước Xong / Cần người", () => {
  assert.equal(currentAiState(["ai:dang-gop", "ai:cho-nguoi"]), AI_STATES.HUMAN_STEP);
  assert.equal(currentAiState(["ai:cho-nguoi", "ai:can-nguoi"]), AI_STATES.NEEDS_HUMAN);
});
