import { test } from "node:test";
import assert from "node:assert/strict";
import { isAckCommentContent, isMergeBackComment, isMergeCheckRequest, roleNeeded } from "./pending";
import { AI_STATES } from "./pipeline";

const human = { isBot: false, text: "Q1 A, Q2 B" };
const pmBot = { isBot: true, text: "🤖 PM-AI · HỎI NGƯỜI LIÊN QUAN · X-1" };
const devBot = { isBot: true, text: "🤖 DEV-AI · CÂU HỎI · X-1" };

test("ai:moi và spec sẵn sàng luôn có việc", () => {
  assert.equal(roleNeeded(AI_STATES.NEW, null), "pm");
  assert.equal(roleNeeded(AI_STATES.SPEC_READY, pmBot), "dev");
});

test("chờ làm rõ / chờ duyệt: chỉ có việc khi người đã trả lời", () => {
  assert.equal(roleNeeded(AI_STATES.NEEDS_CLARIFICATION, pmBot), null);
  assert.equal(roleNeeded(AI_STATES.NEEDS_CLARIFICATION, human), "pm");
  assert.equal(roleNeeded(AI_STATES.NEEDS_CLARIFICATION, null), null);
  assert.equal(roleNeeded(AI_STATES.SPEC_REVIEW, human), "pm");
});

test("DEV hỏi → PM; PM trả lời → DEV", () => {
  assert.equal(roleNeeded(AI_STATES.DEV_BLOCKED, devBot), "pm");
  assert.equal(roleNeeded(AI_STATES.DEV_BLOCKED, { isBot: true, text: "🤖 PM-AI · TRẢ LỜI DEV" }), "dev");
  assert.equal(roleNeeded(AI_STATES.DEV_BLOCKED, human), "pm");
});

test("chờ test / đang code: người góp ý → DEV; đang phân tích → không", () => {
  assert.equal(roleNeeded(AI_STATES.TESTING, human), "dev");
  assert.equal(roleNeeded(AI_STATES.TESTING, devBot), null);
  assert.equal(roleNeeded(AI_STATES.ANALYZING, human), null);
  assert.equal(roleNeeded(AI_STATES.CODING, human), "dev");
});

test("cần người: người vừa bình luận → PM đọc để làm tiếp; bot nói cuối / chưa ai nói → vẫn chờ người", () => {
  assert.equal(roleNeeded(AI_STATES.NEEDS_HUMAN, human), "pm");
  assert.equal(roleNeeded(AI_STATES.NEEDS_HUMAN, devBot), null);
  assert.equal(roleNeeded(AI_STATES.NEEDS_HUMAN, null), null);
});

test("parseWaitSeconds: 0 khi trống / sai, trần 45", async () => {
  const { parseWaitSeconds } = await import("./pending");
  assert.equal(parseWaitSeconds(null), 0);
  assert.equal(parseWaitSeconds("abc"), 0);
  assert.equal(parseWaitSeconds("-5"), 0);
  assert.equal(parseWaitSeconds("20.7"), 20);
  assert.equal(parseWaitSeconds("600"), 45);
});

test("bình luận 'đã nhận' của bot không che bình luận của người", async () => {
  const { lastMeaningfulComment, roleNeeded: rn } = await import("./pending");
  const ack = { isBot: true, text: "🤖 AI · ĐÃ NHẬN · X-1\n\n@Bình chưa xong…" };
  const humanFeedback = { isBot: false, text: "bỏ popup" };
  const last = lastMeaningfulComment([ack, ack, humanFeedback, { isBot: true, text: "🤖 DEV-AI · HOÀN THÀNH" }]);
  assert.deepEqual(last, humanFeedback);
  assert.equal(rn(AI_STATES.TESTING, last), "dev");
  // Người giả mạo khuôn "đã nhận" không được bỏ qua (chỉ bot).
  assert.deepEqual(lastMeaningfulComment([{ isBot: false, text: "🤖 AI · ĐÃ NHẬN" }]), { isBot: false, text: "🤖 AI · ĐÃ NHẬN" });
  assert.equal(lastMeaningfulComment([ack]), null);
});

test("ai:xong: AI thôi theo dõi, kể cả khi người bình luận thêm", () => {
  assert.equal(roleNeeded(AI_STATES.DONE, { isBot: false, text: "cảm ơn" }), null);
  assert.equal(roleNeeded(AI_STATES.DONE, null), null);
});

const reviewBot = { isBot: true, text: "🤖 REVIEW-AI · CHƯA ĐẠT · X-1\n\n- thiếu kiểm quyền" };
const uiuxBot = { isBot: true, text: "🤖 UIUX-AI · CHƯA ĐẠT · X-1" };
const testBot = { isBot: true, text: "  🤖 TEST-AI · LỖI · X-1" };

test("các nhãn kiểm: luôn tới lượt agent kiểm tương ứng", () => {
  for (const last of [null, human, devBot, reviewBot]) {
    assert.equal(roleNeeded(AI_STATES.REVIEW, last), "review");
    assert.equal(roleNeeded(AI_STATES.UIUX, last), "uiux");
    assert.equal(roleNeeded(AI_STATES.QA, last), "tester");
  }
});

test("đang code: agent kiểm vừa trả về → DEV; còn lại DEV đang làm → không", async () => {
  const { lastMeaningfulComment } = await import("./pending");
  assert.equal(roleNeeded(AI_STATES.CODING, reviewBot), "dev");
  assert.equal(roleNeeded(AI_STATES.CODING, uiuxBot), "dev");
  assert.equal(roleNeeded(AI_STATES.CODING, testBot), "dev");
  // DEV đã đăng bình luận nhận sửa → thôi báo
  assert.equal(roleNeeded(AI_STATES.CODING, devBot), null);
  assert.equal(roleNeeded(AI_STATES.CODING, null), null);
  assert.equal(roleNeeded(AI_STATES.CODING, pmBot), null);
  // người góp ý (kể cả gõ giống khuôn của agent kiểm) → DEV
  assert.equal(roleNeeded(AI_STATES.CODING, { isBot: false, text: "🤖 REVIEW-AI · CHƯA ĐẠT" }), "dev"); // người góp ý → DEV
  // bình luận "đã nhận" của bot không che lần trả về
  const ack = { isBot: true, text: "🤖 AI · ĐÃ NHẬN · X-1" };
  assert.equal(roleNeeded(AI_STATES.CODING, lastMeaningfulComment([ack, testBot, devBot])), "dev");
});

test("tiền tố agent kiểm", async () => {
  const { REVIEW_PREFIX, UIUX_PREFIX, TEST_PREFIX, isCheckAgentComment } = await import("./pending");
  assert.equal(REVIEW_PREFIX.test("🤖 REVIEW-AI · ĐẠT"), true);
  assert.equal(UIUX_PREFIX.test("🤖UIUX-AI"), true);
  assert.equal(TEST_PREFIX.test("🤖 TEST-AI · ĐẠT"), true);
  assert.equal(TEST_PREFIX.test("Ghi chú 🤖 TEST-AI"), false);
  assert.equal(isCheckAgentComment(devBot), false);
  assert.equal(isCheckAgentComment(reviewBot), true);
});

test("luật cũ giữ nguyên với vai mới: xong thôi theo dõi; cần người chỉ khi người nói", () => {
  assert.equal(roleNeeded(AI_STATES.DONE, reviewBot), null);
  assert.equal(roleNeeded(AI_STATES.NEEDS_HUMAN, testBot), null);
  assert.equal(roleNeeded(AI_STATES.TESTING, testBot), null);
});

test("parsePendingRoles / hasPendingWork: long-poll chỉ trả sớm khi có việc của vai đang hỏi", async () => {
  const { parsePendingRoles, hasPendingWork } = await import("./pending");
  assert.equal(parsePendingRoles(null), null);
  assert.equal(parsePendingRoles(" , "), null);
  assert.deepEqual(parsePendingRoles("Review, uiux,review"), ["review", "uiux"]);
  assert.throws(() => parsePendingRoles("review,qa"), /qa/);
  const zero = { pm: 0, dev: 0, review: 0, uiux: 0, tester: 0, research: 0, plan: 0, discovery: 0, adopt: 0, feedback: 0, summary: 0 };
  assert.equal(hasPendingWork(zero, null), false);
  assert.equal(hasPendingWork({ ...zero, plan: 1 }, null), true);
  assert.equal(hasPendingWork({ ...zero, tester: 2 }, null), true);
  assert.equal(hasPendingWork({ ...zero, pm: 3, dev: 1 }, ["review"]), false);
  assert.equal(hasPendingWork({ ...zero, review: 1 }, ["review", "uiux"]), true);
});

test("đang code: bộ chạy gộp hỏng trả về (DEV-AI · CẦN CẬP NHẬT NHÁNH) → DEV; bình luận DEV khác / người giả khuôn → như cũ", () => {
  const mergeBack = { isBot: true, text: "🤖 DEV-AI · CẦN CẬP NHẬT NHÁNH · X-1\n\nChưa gộp — Dev cập nhật nhánh `ai/X-1`" };
  assert.equal(roleNeeded(AI_STATES.CODING, mergeBack), "dev");
  assert.equal(isMergeBackComment(mergeBack), true);
  // Dev đã nhận sửa / báo xong → không báo nữa
  assert.equal(roleNeeded(AI_STATES.CODING, { isBot: true, text: "🤖 DEV-AI · ĐANG SỬA · X-1" }), null);
  assert.equal(roleNeeded(AI_STATES.CODING, { isBot: true, text: "🤖 DEV-AI · CHỜ GỘP TAY · X-1" }), null);
  // người gõ đúng khuôn: không phải bình luận bot (nhưng người góp ý vẫn → DEV như cũ)
  assert.equal(isMergeBackComment({ isBot: false, text: mergeBack.text }), false);
});

test("Discovery: /pending có thêm discovery / adopt — long-poll Agent PO trả sớm khi có mục cần chấm / cần nhận", async () => {
  const { parsePendingRoles, hasPendingWork, PENDING_KINDS } = await import("./pending");
  assert.ok(PENDING_KINDS.includes("discovery") && PENDING_KINDS.includes("adopt"));
  assert.deepEqual(parsePendingRoles("discovery,adopt"), ["discovery", "adopt"]);
  const zero = { pm: 0, dev: 0, review: 0, uiux: 0, tester: 0, research: 0, plan: 0, discovery: 0, adopt: 0, feedback: 0, summary: 0 };
  assert.equal(hasPendingWork({ ...zero, discovery: 1 }, null), true);
  assert.equal(hasPendingWork({ ...zero, adopt: 2 }, ["adopt"]), true);
  assert.equal(hasPendingWork({ ...zero, adopt: 2 }, ["review"]), false);
});

test("Bảng Feedback: /pending có thêm feedback — long-poll Agent PO trả sớm khi có mục cần chấm; bộ chạy cũ không xin vẫn chạy", async () => {
  const { parsePendingRoles, hasPendingWork, PENDING_KINDS } = await import("./pending");
  assert.ok(PENDING_KINDS.includes("feedback"));
  assert.deepEqual(parsePendingRoles("discovery,feedback"), ["discovery", "feedback"]);
  const zero = { pm: 0, dev: 0, review: 0, uiux: 0, tester: 0, research: 0, plan: 0, discovery: 0, adopt: 0, feedback: 0, summary: 0 };
  assert.equal(hasPendingWork({ ...zero, feedback: 1 }, null), true);
  assert.equal(hasPendingWork({ ...zero, feedback: 3 }, ["feedback"]), true);
  // Bộ chạy cũ chỉ xin plan / discovery / adopt: mục Feedback không đánh thức nó.
  assert.equal(hasPendingWork({ ...zero, feedback: 3 }, ["plan", "discovery", "adopt"]), false);
});

// ── Agent hỏi nhau theo MŨI TÊN người nhận (docs/superpowers/specs/2026-11-11-agent-team-qa-design.md) ──
const bot = (text: string) => ({ isBot: true, text });
const WAITING = [AI_STATES.DEV_BLOCKED, AI_STATES.NEEDS_CLARIFICATION] as const;

test("mũi tên: ở cả 2 trạng thái chờ trả lời, bình luận BOT có mũi tên → vai người nhận", () => {
  const cases: [string, string][] = [
    ["🤖 DEV-AI · CÂU HỎI → UIUX-AI · KEY-12", "uiux"],
    ["🤖 DEV-AI · CÂU HỎI → TEST-AI · KEY-12", "tester"],
    ["🤖 DEV-AI · CÂU HỎI → PM-AI · KEY-12", "pm"],
    ["🤖 UIUX-AI · TRẢ LỜI → DEV-AI · KEY-12", "dev"],
    ["🤖 TEST-AI · TRẢ LỜI → DEV-AI · KEY-12", "dev"],
    ["🤖 UIUX-AI · CÂU HỎI → PM-AI · KEY-12", "pm"], // UI/UX không chắc → chuyển lên PO
    ["🤖 PM-AI · CÂU HỎI → RESEARCH-AI · KEY-12", "research"],
    ["🤖 RESEARCH-AI · TRẢ LỜI → PM-AI · KEY-12", "pm"],
    ["🤖 REVIEW-AI · CÂU HỎI → DEV-AI · KEY-12", "dev"], // REVIEW-AI gửi được (chỉ không nhận)
  ];
  for (const state of WAITING) {
    for (const [text, role] of cases) assert.equal(roleNeeded(state, bot(`${text}\n\nNội dung câu hỏi…`)), role, `${state} · ${text}`);
  }
});

test("mũi tên: người gõ đúng khuôn không định tuyến — như luật cũ (người trả lời → PM)", () => {
  for (const state of WAITING) {
    assert.equal(roleNeeded(state, { isBot: false, text: "🤖 DEV-AI · CÂU HỎI → UIUX-AI · KEY-12" }), "pm");
    assert.equal(roleNeeded(state, { isBot: false, text: "🤖 PM-AI · CÂU HỎI → RESEARCH-AI · KEY-12" }), "pm");
  }
});

test("không mũi tên: luật cũ giữ nguyên (bộ chạy cũ vẫn chạy)", () => {
  assert.equal(roleNeeded(AI_STATES.DEV_BLOCKED, bot("🤖 DEV-AI · CÂU HỎI · KEY-12")), "pm");
  assert.equal(roleNeeded(AI_STATES.DEV_BLOCKED, bot("🤖 PM-AI · TRẢ LỜI DEV · KEY-12")), "dev");
  assert.equal(roleNeeded(AI_STATES.DEV_BLOCKED, bot("🤖 UIUX-AI · CHƯA ĐẠT · KEY-12")), null);
  assert.equal(roleNeeded(AI_STATES.NEEDS_CLARIFICATION, pmBot), null);
  assert.equal(roleNeeded(AI_STATES.NEEDS_CLARIFICATION, bot("🤖 PM-AI · CÂU HỎI · KEY-12")), null);
});

test("mũi tên tới REVIEW-AI / dòng đầu sai khuôn → bỏ qua, dùng luật cũ", () => {
  const ignored = [
    "🤖 DEV-AI · CÂU HỎI → REVIEW-AI · KEY-12", // Review không nhận câu hỏi
    "🤖 DEV-AI · CÂU HỎI → UIUX-AI", // thiếu mã task
    "🤖 DEV-AI · CÂU HỎI → UIUX-AI · 12", // mã sai
    "🤖 DEV-AI · HỎI → UIUX-AI · KEY-12", // từ khoá sai
    "🤖 DEV-AI · CÂU HỎI → QA-AI · KEY-12", // người nhận lạ
    "🤖 BOSS-AI · CÂU HỎI → UIUX-AI · KEY-12", // người gửi lạ
    "Ghi chú 🤖 DEV-AI · CÂU HỎI → UIUX-AI · KEY-12", // không ở đầu dòng
    "🤖 DEV-AI · CÂU HỎI\n→ UIUX-AI · KEY-12", // mũi tên không ở dòng đầu
  ];
  for (const text of ignored) {
    assert.equal(roleNeeded(AI_STATES.NEEDS_CLARIFICATION, bot(text)), null, text);
    // ở dev-cho-tra-loi: tiền tố DEV-AI → luật cũ "DEV hỏi → PM"; BOSS-AI → không ai
    assert.equal(roleNeeded(AI_STATES.DEV_BLOCKED, bot(text)), text.startsWith("🤖 DEV-AI") ? "pm" : null, text);
  }
});

test("addressedRole: khoảng trắng thừa / NFD / thực thể &rarr; vẫn đọc được; chỉ bot", async () => {
  const { addressedRole } = await import("./pending");
  assert.equal(addressedRole(bot("  🤖 DEV-AI · CÂU HỎI → UIUX-AI · KEY-12  ")), "uiux");
  assert.equal(addressedRole(bot("🤖 DEV-AI · CÂU HỎI → UIUX-AI · KEY-12".normalize("NFD"))), "uiux");
  assert.equal(addressedRole(bot("🤖 DEV-AI · CÂU HỎI &rarr; TEST-AI · KEY-12")), "tester");
  assert.equal(addressedRole(bot("🤖 DEV-AI · CÂU HỎI → UIUX-AI · KEY-12X")), null);
  assert.equal(addressedRole({ isBot: false, text: "🤖 DEV-AI · CÂU HỎI → UIUX-AI · KEY-12" }), null);
});

test("mũi tên chỉ có tác dụng ở 2 trạng thái chờ trả lời — các trạng thái khác như cũ", () => {
  const ask = bot("🤖 DEV-AI · CÂU HỎI → UIUX-AI · KEY-12");
  assert.equal(roleNeeded(AI_STATES.CODING, ask), null);
  assert.equal(roleNeeded(AI_STATES.SPEC_REVIEW, ask), null);
  assert.equal(roleNeeded(AI_STATES.NEEDS_HUMAN, ask), null);
  assert.equal(roleNeeded(AI_STATES.QA, ask), "tester");
});

test("bình luận 'đã nhận' sau câu hỏi không che mũi tên", async () => {
  const { lastMeaningfulComment } = await import("./pending");
  const last = lastMeaningfulComment([bot("🤖 AI · ĐÃ NHẬN · KEY-12"), bot("🤖 DEV-AI · CÂU HỎI → TEST-AI · KEY-12")]);
  assert.equal(roleNeeded(AI_STATES.DEV_BLOCKED, last), "tester");
});

test("research: là 1 vai của /pending — xin việc như uiux / tester", async () => {
  const { AGENT_ROLES, PENDING_KINDS, parsePendingRoles, hasPendingWork } = await import("./pending");
  assert.ok(AGENT_ROLES.includes("research"));
  assert.ok(PENDING_KINDS.includes("research"));
  assert.deepEqual(parsePendingRoles("research"), ["research"]);
  const zero = { pm: 0, dev: 0, review: 0, uiux: 0, tester: 0, research: 0, plan: 0, discovery: 0, adopt: 0, feedback: 0, summary: 0 };
  assert.equal(hasPendingWork({ ...zero, research: 1 }, ["research"]), true);
  assert.equal(hasPendingWork({ ...zero, research: 1 }, ["uiux", "tester"]), false);
  assert.equal(hasPendingWork({ ...zero, uiux: 1 }, ["research"]), false);
});

test("Agent Marketing / Meeting đã bỏ: roles=marketing / meeting → lỗi", async () => {
  const { parsePendingRoles } = await import("./pending");
  assert.throws(() => parsePendingRoles("marketing"), /roles không hợp lệ/);
  assert.throws(() => parsePendingRoles("meeting"), /roles không hợp lệ/);
});

test("bình luận \"ĐÃ NHẬN\" của bot (HTML đã lưu) → không gửi thông báo; bình luận khác vẫn gửi", () => {
  assert.equal(isAckCommentContent("<p>🤖 AI · ĐÃ NHẬN · EXC-12 — đang đọc</p>"), true);
  assert.equal(isAckCommentContent("<p>&nbsp; 🤖 AI · ĐÃ NHẬN</p>"), true);
  assert.equal(isAckCommentContent("<p>🤖 DEV-AI · XONG · EXC-12</p>"), false);
  assert.equal(isAckCommentContent("<p>Anh xem lại 🤖 AI · ĐÃ NHẬN</p>"), false);
});

// ---------- Bot đọc mọi bình luận của người (2026-11-21) ----------

const at = (min: number) => new Date(Date.UTC(2026, 10, 20, 4, min));
const devDone = { isBot: true, text: "🤖 DEV-AI · HOÀN THÀNH · EXC-698", createdAt: at(0) };
const reviewPass = { isBot: true, text: "🤖 TEST-AI · ĐẠT · EXC-698", createdAt: at(5) };
const ask = { isBot: false, text: "làm cho tất cả chế độ đi", createdAt: at(13) };
const ackBot = { isBot: true, text: "🤖 AI · ĐÃ NHẬN · EXC-698", createdAt: at(14) };
const facts = { stepRole: null, enteredAt: at(6), statusDone: false };

test("roleNeededFor: chờ duyệt code — người bình luận thường → PO đọc (EXC-698 11:13)", async () => {
  const { roleNeededFor } = await import("./pending");
  assert.equal(roleNeededFor(AI_STATES.CODE_REVIEW, [ask, reviewPass, devDone], facts), "pm");
  // "đã nhận" của bot không che.
  assert.equal(roleNeededFor(AI_STATES.CODE_REVIEW, [ackBot, ask, reviewPass], facts), "pm");
  // Bot đã đọc / trả lời → thôi.
  assert.equal(roleNeededFor(AI_STATES.CODE_REVIEW, [{ isBot: true, text: "🤖 PM-AI · TRẢ LỜI · EXC-698", createdAt: at(15) }, ask], facts), null);
  // Chưa ai bình luận sau khi bot đưa sang chờ duyệt → không có việc.
  assert.equal(roleNeededFor(AI_STATES.CODE_REVIEW, [reviewPass, devDone], facts), null);
});

test("roleNeededFor: câu nút bấm / bình luận ghi cùng lúc đổi bước không tính là yêu cầu mới", async () => {
  const { roleNeededFor } = await import("./pending");
  const approve = { isBot: false, text: "✅ Duyệt code — người gộp PR (quy trình không có bước gộp)", createdAt: at(20) };
  assert.equal(roleNeededFor(AI_STATES.DONE, [approve], { ...facts, enteredAt: at(1) }), null);
  const stepDone = { isBot: false, text: "✅ Người test tay — xong (Bình)", createdAt: at(20) };
  assert.equal(roleNeededFor(AI_STATES.DONE, [stepDone], { ...facts, enteredAt: at(1) }), null);
  // Bình luận viết trước / cùng lúc việc vào bước (vd người xác nhận test đạt rồi bot đưa sang Xong) → không phải bình luận mới.
  assert.equal(roleNeededFor(AI_STATES.DONE, [ask], { ...facts, enteredAt: at(13) }), null);
  assert.equal(roleNeededFor(AI_STATES.DONE, [ask], { ...facts, enteredAt: at(12) }), "pm");
});

test("roleNeededFor: việc người đã đóng (DONE) — chỉ PO đọc bình luận mới ở ai:xong / ai:can-nguoi / ai:cho-duyet-code", async () => {
  const { roleNeededFor } = await import("./pending");
  const done = { ...facts, statusDone: true };
  assert.equal(roleNeededFor(AI_STATES.DONE, [ask], done), "pm");
  assert.equal(roleNeededFor(AI_STATES.NEEDS_HUMAN, [ask, { isBot: true, text: "🤖 DEV-AI · CẦN NGƯỜI · X-1" }], done), "pm");
  assert.equal(roleNeededFor(AI_STATES.CODE_REVIEW, [ask], done), "pm");
  // Việc đóng giữa chừng ở bước khác → không vai nào nhận (kể cả Dev / agent kiểm).
  assert.equal(roleNeededFor(AI_STATES.CODING, [ask], done), null);
  assert.equal(roleNeededFor(AI_STATES.REVIEW, [ask], done), null);
  assert.equal(roleNeededFor(AI_STATES.DONE, [{ isBot: true, text: "🤖 DEV-AI · ĐÃ GỘP · X-1" }], done), null);
});

test("roleNeededFor: đang code — bình luận người bị bot khác đè vẫn về Dev (so với bình luận DEV-AI thật mới nhất)", async () => {
  const { roleNeededFor } = await import("./pending");
  const po = { isBot: true, text: "🤖 PM-AI · CHUYỂN DEV SỬA · EXC-698", createdAt: at(30) };
  // Người góp ý sau lần Dev giao, rồi PO báo đã chuyển → Dev.
  assert.equal(roleNeededFor(AI_STATES.CODING, [po, ask, devDone], facts), "dev");
  // Dev đã nhận sửa ("ĐANG SỬA" — bình luận thật) sau góp ý → Dev đang chạy, không báo nữa.
  const reworking = { isBot: true, text: "🤖 DEV-AI · ĐANG SỬA · EXC-698", createdAt: at(31) };
  assert.equal(roleNeededFor(AI_STATES.CODING, [po, reworking, ask, devDone], facts), null);
  // "Đã nhận" của Dev không phải bình luận thật.
  assert.equal(roleNeededFor(AI_STATES.CODING, [po, { isBot: true, text: "🤖 AI · ĐÃ NHẬN · bắt đầu code" }, ask, devDone], facts), "dev");
  // Chưa có bình luận DEV-AI thật nào (Dev mới nhận) → luật cũ: bình luận cuối là bot → không báo.
  assert.equal(roleNeededFor(AI_STATES.CODING, [po, ask], facts), null);
  // Luật cũ vẫn giữ: bình luận cuối là người → Dev.
  assert.equal(roleNeededFor(AI_STATES.CODING, [ask, devDone], facts), "dev");
});

test("roleNeededFor: trạng thái khác như roleNeededAt", async () => {
  const { roleNeededFor } = await import("./pending");
  assert.equal(roleNeededFor(AI_STATES.REVIEW, [ask], facts), "review");
  assert.equal(roleNeededFor(AI_STATES.AGENT_STEP, [ask], { ...facts, stepRole: "uiux" }), "uiux");
  assert.equal(roleNeededFor(AI_STATES.HUMAN_STEP, [ask], facts), null);
  assert.equal(roleNeededFor(AI_STATES.NEEDS_HUMAN, [ask], facts), "pm");
});

test("isSilentBotCommentContent: 'đã nhận' và 'đã đọc' của bot không báo ai; bình luận khác vẫn báo", async () => {
  const { isSilentBotCommentContent } = await import("./pending");
  assert.equal(isSilentBotCommentContent("<p>🤖 AI · ĐÃ NHẬN · X-1</p>"), true);
  assert.equal(isSilentBotCommentContent("<p>🤖 PM-AI · ĐÃ ĐỌC · EXC-698</p><p>👍</p>"), true);
  assert.equal(isSilentBotCommentContent("<p>🤖 REVIEW-AI · ĐÃ ĐỌC · EXC-698</p>"), true);
  assert.equal(isSilentBotCommentContent("<p>🤖 PM-AI · TRẢ LỜI · EXC-698</p>"), false);
  assert.equal(isSilentBotCommentContent("<p>ĐÃ ĐỌC</p>"), false);
});

test("summary (Tổng kết việc của Agent PO): 1 loại việc của /pending, đánh thức long-poll; summaryBackfill không phải loại", async () => {
  const { AGENT_ROLES, PENDING_KINDS, hasPendingWork, parsePendingRoles } = await import("./pending");
  assert.ok(!(AGENT_ROLES as readonly string[]).includes("summary"));
  assert.equal(PENDING_KINDS.filter((k) => k === "summary").length, 1);
  assert.ok(!(PENDING_KINDS as readonly string[]).includes("summaryBackfill"));
  assert.deepEqual(parsePendingRoles("summary,pm"), ["summary", "pm"]);
  assert.throws(() => parsePendingRoles("summaryBackfill"));
  const zero = { pm: 0, dev: 0, review: 0, uiux: 0, tester: 0, research: 0, plan: 0, discovery: 0, adopt: 0, feedback: 0, summary: 0 };
  assert.equal(hasPendingWork({ ...zero, summary: 1 }, null), true);
  assert.equal(hasPendingWork({ ...zero, summary: 1 }, ["pm"]), false);
  assert.equal(hasPendingWork(zero, null), false);
});

test("đang gộp: bộ chạy Dev nhờ soát phần gộp (DEV-AI · NHỜ SOÁT PHẦN GỘP) → Review; Review soát xong / bình luận khác → Dev", () => {
  const ask = { isBot: true, text: "🤖 DEV-AI · NHỜ SOÁT PHẦN GỘP · X-1\n\nCode mới trên nhánh dev đụng phần của việc này…" };
  assert.equal(isMergeCheckRequest(ask), true);
  assert.equal(roleNeeded(AI_STATES.MERGING, ask), "review");
  // Người gõ đúng khuôn không tính — không đánh thức Review.
  assert.equal(isMergeCheckRequest({ isBot: false, text: ask.text }), false);
  assert.equal(roleNeeded(AI_STATES.MERGING, { isBot: false, text: ask.text }), "dev");
  // Chữ nằm giữa bài (không phải dòng đầu) không tính.
  assert.equal(roleNeeded(AI_STATES.MERGING, { isBot: true, text: "🤖 DEV-AI · ĐÃ GỘP · X-1\n\n🤖 DEV-AI · NHỜ SOÁT PHẦN GỘP" }), "dev");
  // Review đã soát (ổn / chưa ổn) → lượt của Dev (gộp tiếp hoặc trả về vòng sửa).
  assert.equal(roleNeeded(AI_STATES.MERGING, { isBot: true, text: "🤖 REVIEW-AI · PHẦN GỘP ỔN · X-1" }), "dev");
  assert.equal(roleNeeded(AI_STATES.MERGING, { isBot: true, text: "🤖 REVIEW-AI · PHẦN GỘP CHƯA ỔN · X-1" }), "dev");
  assert.equal(roleNeeded(AI_STATES.MERGING, null), "dev");
  // Trạng thái khác không bị ảnh hưởng.
  assert.equal(roleNeeded(AI_STATES.CODING, ask), null);
});

test("roleNeededFor (đường /pending thật): đang gộp + Dev nhờ soát phần gộp → Review; Review soát xong → Dev", async () => {
  const { roleNeededFor } = await import("./pending");
  const facts = { stepRole: null, enteredAt: null, statusDone: false };
  const ask = { isBot: true, text: "🤖 DEV-AI · NHỜ SOÁT PHẦN GỘP · X-1\n\nchi tiết" };
  assert.equal(roleNeededFor(AI_STATES.MERGING, [ask], facts), "review");
  assert.equal(roleNeededFor(AI_STATES.MERGING, [{ isBot: true, text: "🤖 AI · ĐÃ NHẬN · X-1" }, ask], facts), "review");
  assert.equal(roleNeededFor(AI_STATES.MERGING, [{ isBot: true, text: "🤖 REVIEW-AI · PHẦN GỘP ỔN · X-1" }, ask], facts), "dev");
});
