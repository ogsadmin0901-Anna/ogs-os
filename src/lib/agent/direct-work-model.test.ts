import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isStartWorkBody,
  directRoleOf,
  directTaskRole,
  handbackBlockReason,
  handbackTarget,
  isDirectOutputText,
  pickAssignedBy,
  type DirectTaskFacts,
  type HandbackFacts,
} from "./direct-work-model";

// Task giao thẳng cho bot Research: chưa có nhãn ai:*, chưa xong, chưa có bình luận nào.
const base: DirectTaskFacts = { role: "research", isAssignee: true, isEpic: false, hasAiLabel: false, isDone: false, comments: [] };

const human = { bySelf: false, isBot: false, text: "Tìm giúp giá camera AI ở VN" };
const selfResearch = { bySelf: true, isBot: true, text: "🤖 RESEARCH-AI · TÌM HIỂU · EXC-12\n\n1. …" };
const selfNeedInfo = { bySelf: true, isBot: true, text: "🤖 REVIEW-AI · CẦN THÊM THÔNG TIN · EXC-12" };
const selfAck = { bySelf: true, isBot: true, text: "🤖 AI · ĐÃ NHẬN · EXC-12" };
const otherBotResult = { bySelf: false, isBot: true, text: "🤖 UIUX-AI · KẾT QUẢ · EXC-12" };

test("directRoleOf: po / pm cũ → pm; review / uiux / tester / research giữ; dev / lạ / chưa có hồ sơ → null", () => {
  assert.equal(directRoleOf("po"), "pm");
  assert.equal(directRoleOf("pm"), "pm");
  for (const r of ["review", "uiux", "tester", "research"] as const) assert.equal(directRoleOf(r), r);
  assert.equal(directRoleOf(" Research "), "research");
  assert.equal(directRoleOf("dev"), null);
  assert.equal(directRoleOf("lạ"), null);
  assert.equal(directRoleOf(null), null);
  assert.equal(directRoleOf(undefined), null);
});

test("isDirectOutputText: KẾT QUẢ / TÌM HIỂU / CẦN THÊM THÔNG TIN của 6 vai; mũi tên hỏi nhau và vai DEV không khớp", () => {
  assert.equal(isDirectOutputText("🤖 RESEARCH-AI · TÌM HIỂU · EXC-12"), true);
  assert.equal(isDirectOutputText("🤖 MARKETING-AI · KẾT QUẢ · APP-984"), true);
  assert.equal(isDirectOutputText("🤖 MARKETING-AI · CẦN THÊM THÔNG TIN · APP-984"), true);
  // Bình luận của lượt viết bài (không phải kết quả việc giao thẳng) không khớp.
  assert.equal(isDirectOutputText("🤖 MARKETING-AI · BẢN NHÁP · 3 bài · APP-991"), false);
  assert.equal(isDirectOutputText("  🤖 PM-AI · KẾT QUẢ · QMS-3\nnội dung"), true);
  assert.equal(isDirectOutputText("🤖 TEST-AI·CẦN THÊM THÔNG TIN·EXC-1"), true);
  assert.equal(isDirectOutputText("🤖 UIUX-AI · KẾT QUẢ · EXC-12"), true);
  assert.equal(isDirectOutputText("🤖 RESEARCH-AI · TRẢ LỜI → PM-AI · EXC-12"), false);
  assert.equal(isDirectOutputText("🤖 DEV-AI · KẾT QUẢ · EXC-12"), false);
  assert.equal(isDirectOutputText("🤖 RESEARCH-AI · TÌM HIỂU"), false);
  assert.equal(isDirectOutputText("ghi chú\n🤖 RESEARCH-AI · TÌM HIỂU · EXC-12"), false);
});

test("việc mới giao thẳng (chưa bình luận / chỉ người bình luận) → vai của bot", () => {
  assert.equal(directTaskRole(base), "research");
  assert.equal(directTaskRole({ ...base, comments: [human] }), "research");
  assert.equal(directTaskRole({ ...base, role: "pm" }), "pm");
  assert.equal(directTaskRole({ ...base, role: "tester" }), "tester");
});

test("bot đã đăng kết quả / hỏi thêm, chưa ai nói thêm → thôi báo", () => {
  assert.equal(directTaskRole({ ...base, comments: [selfResearch, human] }), null);
  assert.equal(directTaskRole({ ...base, role: "review", comments: [selfNeedInfo, human] }), null);
  // "đã nhận" / bình luận bot khác sau lượt của bot không phải người → vẫn thôi báo.
  assert.equal(directTaskRole({ ...base, comments: [selfAck, otherBotResult, selfResearch] }), null);
});

test("người bình luận sau lượt cuối của bot (và vẫn giao cho bot) → làm tiếp", () => {
  assert.equal(directTaskRole({ ...base, comments: [human, selfResearch] }), "research");
  assert.equal(directTaskRole({ ...base, comments: [selfAck, human, selfResearch, human] }), "research");
  // Kết quả của BOT KHÁC không chặn bot này.
  assert.equal(directTaskRole({ ...base, comments: [otherBotResult] }), "research");
  // Người gõ đúng khuôn kết quả không tính là bot đã làm.
  assert.equal(directTaskRole({ ...base, comments: [{ bySelf: false, isBot: false, text: selfResearch.text }] }), "research");
});

test("không phải việc giao thẳng: bot Dev / chưa hồ sơ, không là người làm, Epic, có nhãn ai:*, đã xong", () => {
  assert.equal(directTaskRole({ ...base, role: null }), null);
  assert.equal(directTaskRole({ ...base, role: directRoleOf("dev") }), null);
  assert.equal(directTaskRole({ ...base, isAssignee: false }), null);
  assert.equal(directTaskRole({ ...base, isEpic: true }), null);
  assert.equal(directTaskRole({ ...base, hasAiLabel: true }), null);
  assert.equal(directTaskRole({ ...base, isDone: true }), null);
});

const thang = { username: "thang", name: "Thắng", isBot: false };
const lan = { username: "lan", name: "Lan", isBot: false };
const poBot = { username: "agent-po", name: "Agent PO", isBot: true };

test("pickAssignedBy: người thật gần nhất đặt người làm hiện tại; lần do bot đặt bỏ qua; không có → null", () => {
  const rows = [
    { newValue: "bot-r", user: poBot },
    { newValue: "bot-r", user: thang },
    { newValue: "x", user: lan },
    { newValue: "bot-r", user: lan },
  ];
  assert.deepEqual(pickAssignedBy(rows, "bot-r"), { username: "thang", name: "Thắng" });
  assert.equal(pickAssignedBy([{ newValue: "bot-r", user: poBot }], "bot-r"), null);
  assert.equal(pickAssignedBy([{ newValue: "x", user: thang }], "bot-r"), null);
  assert.equal(pickAssignedBy([], "bot-r"), null);
  assert.equal(pickAssignedBy(rows, null), null);
});

test("handbackTarget: chỉ body đúng 1 khoá assignee là username", () => {
  assert.equal(handbackTarget({ assignee: "thang" }), "thang");
  assert.equal(handbackTarget({ assignee: " thang " }), "thang");
  assert.equal(handbackTarget({ assignee: null }), null);
  assert.equal(handbackTarget({ assignee: "" }), null);
  assert.equal(handbackTarget({ assignee: "thang", status: "DONE" }), null);
  assert.equal(handbackTarget({ title: "x" }), null);
  assert.equal(handbackTarget(null), null);
  assert.equal(handbackTarget(["thang"]), null);
});

const okBack: HandbackFacts = { isAssignee: true, target: { isBot: false, locked: false, isMember: true } };

test("handbackBlockReason: bot đang là người làm giao lại cho người cùng space → được", () => {
  assert.equal(handbackBlockReason(okBack), null);
});

test("handbackBlockReason: không là người làm / không có người / khoá / bot / ngoài space → chặn", () => {
  assert.match(handbackBlockReason({ ...okBack, isAssignee: false }) ?? "", /đang là người làm/);
  assert.match(handbackBlockReason({ ...okBack, target: null }) ?? "", /Không có người dùng/);
  assert.match(handbackBlockReason({ isAssignee: true, target: { isBot: false, locked: true, isMember: true } }) ?? "", /khoá/);
  assert.match(handbackBlockReason({ isAssignee: true, target: { isBot: true, locked: false, isMember: true } }) ?? "", /không giao cho bot/);
  assert.match(handbackBlockReason({ isAssignee: true, target: { isBot: false, locked: false, isMember: false } }) ?? "", /thành viên space/);
});

test("isStartWorkBody: chỉ đúng { status: IN_PROGRESS }", () => {
  assert.equal(isStartWorkBody({ status: "IN_PROGRESS" }), true);
  assert.equal(isStartWorkBody({ status: "DONE" }), false);
  assert.equal(isStartWorkBody({ status: "IN_PROGRESS", assignee: "x" }), false);
  assert.equal(isStartWorkBody([]), false);
  assert.equal(isStartWorkBody(null), false);
});
