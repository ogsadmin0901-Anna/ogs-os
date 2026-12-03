import { test } from "node:test";
import assert from "node:assert/strict";
import { CODE_BLOCK_STATES, codeBlockOf, reviewBlockOf, imageBotRole, isCodeBlockState, parseCodeReview, untestedItems, UNTESTED_HEADING, type ReviewComment, type ReviewAttachment } from "./code-review-view";
import { htmlToText, markdownToHtml } from "./markdown";

const t = (min: number) => new Date(Date.UTC(2026, 10, 11, 8, min));
const bot = (text: string, min: number): ReviewComment => ({ text, authorIsBot: true, createdAt: t(min) });
const human = (text: string, min: number): ReviewComment => ({ text, authorIsBot: false, createdAt: t(min) });
const img = (name: string, min: number, uploaderIsBot = true): ReviewAttachment => ({
  mimeType: "image/png",
  fileUrl: `/uploads/${name}`,
  fileName: name,
  createdAt: t(min),
  uploaderIsBot,
});
/** Bình luận bot như qua API thật: markdown → HTML (lưu) → chữ (đọc). */
const botMd = (md: string, min: number): ReviewComment => {
  const html = markdownToHtml(md);
  return { text: htmlToText(html), html, authorIsBot: true, createdAt: t(min) };
};

const DELIVERY = [
  "🤖 DEV-AI · HOÀN THÀNH · QMS-12",
  "Đã làm xong.",
  "PR (arena/arena-qms): https://github.com/arena/arena-qms/pull/5",
  "PR (arena/arena-agent): https://github.com/arena/arena-agent/pull/9",
].join("\n");

test("2 PR của 2 repo lấy từ dòng bộ chạy ghi", () => {
  const v = parseCodeReview([bot(DELIVERY, 1)], []);
  assert.deepEqual(v.prs, [
    { repo: "arena/arena-qms", url: "https://github.com/arena/arena-qms/pull/5" },
    { repo: "arena/arena-agent", url: "https://github.com/arena/arena-agent/pull/9" },
  ]);
  assert.deepEqual(v.checks, []);
  assert.deepEqual(v.images, []);
});

test("dòng 'PR: <link>' cũ: repo lấy từ link", () => {
  const v = parseCodeReview([bot("🤖 DEV-AI · HOÀN THÀNH · QMS-1\nPR: https://github.com/a/b/pull/3", 1)], []);
  assert.deepEqual(v.prs, [{ repo: "a/b", url: "https://github.com/a/b/pull/3" }]);
});

test("chỉ lấy lần Dev gửi PR cuối (ĐÃ SỬA thay HOÀN THÀNH)", () => {
  const fixed = "🤖 DEV-AI · ĐÃ SỬA · QMS-12\nPR (arena/arena-qms): https://github.com/arena/arena-qms/pull/5";
  const v = parseCodeReview([bot(DELIVERY, 1), bot(fixed, 5)], []);
  assert.equal(v.prs.length, 1);
  assert.equal(v.prs[0]?.repo, "arena/arena-qms");
});

test("bình luận Review cũ trước lần Dev gửi PR cuối bị bỏ", () => {
  const comments = [
    bot(DELIVERY, 1),
    bot("🤖 REVIEW-AI · TRẢ VỀ · QMS-12\nLỗi A", 2),
    bot("🤖 DEV-AI · ĐÃ SỬA · QMS-12\nPR (arena/arena-qms): https://github.com/arena/arena-qms/pull/5", 3),
    bot("🤖 REVIEW-AI · ĐẠT · QMS-12\nỔn", 4),
  ];
  const v = parseCodeReview(comments, []);
  assert.deepEqual(v.checks.map((c) => [c.role, c.text]), [["review", "🤖 REVIEW-AI · ĐẠT · QMS-12\nỔn"]]);
});

test("mỗi vai lấy bình luận mới nhất; thứ tự review, uiux, tester; bỏ bình luận người và ack", () => {
  const comments = [
    bot(DELIVERY, 1),
    bot("🤖 TEST-AI · ĐẠT · QMS-12\nTester", 5),
    bot("🤖 UIUX-AI · TRẢ VỀ · QMS-12\ncũ", 2),
    bot("🤖 UIUX-AI · ĐẠT · QMS-12\nmới", 3),
    bot("🤖 REVIEW-AI · ĐẠT · QMS-12\nR", 2),
    bot("🤖 AI · ĐÃ NHẬN · QMS-12", 6),
    human("🤖 REVIEW-AI · ĐẠT · giả mạo", 7),
  ];
  const v = parseCodeReview(comments, []);
  assert.deepEqual(v.checks.map((c) => c.role), ["review", "uiux", "tester"]);
  assert.match(v.checks[1]?.text ?? "", /mới/);
  assert.equal(v.checks[0]?.at, t(2).toISOString());
});

test("khối 'Commit đã kiểm (bộ chạy ghi)' ở cuối bình luận Tester bị ẩn", () => {
  const text = "🤖 TEST-AI · ĐẠT · QMS-12\nAC1 đạt\nCommit đã kiểm (bộ chạy ghi):\nĐã test: arena/arena-qms@" + "a".repeat(40);
  const v = parseCodeReview([bot(DELIVERY, 1), bot(text, 2)], []);
  assert.equal(v.checks[0]?.text, "🤖 TEST-AI · ĐẠT · QMS-12\nAC1 đạt");
});

test("ảnh trước lần Dev gửi PR cuối bị bỏ; chỉ image/*", () => {
  const atts: ReviewAttachment[] = [
    img("cu.png", 0),
    img("moi.png", 3),
    { mimeType: "application/pdf", fileUrl: "/uploads/x.pdf", fileName: "x.pdf", createdAt: t(4), uploaderIsBot: true },
  ];
  const v = parseCodeReview([bot(DELIVERY, 1), bot(DELIVERY, 2)], atts);
  assert.deepEqual(v.images, [{ url: "/uploads/moi.png", name: "moi.png", byBot: true, botRole: null }]);
});

test("không có lần Dev gửi PR nào → không PR, không ảnh/kết quả bị cắt oan", () => {
  const v = parseCodeReview([bot("🤖 TEST-AI · ĐẠT · QMS-12\nok", 2)], [img("a.png", 1)]);
  assert.deepEqual(v.prs, []);
  assert.equal(v.checks.length, 1);
  assert.equal(v.images.length, 1);
});

test("link không phải GitHub PR bị bỏ", () => {
  const v = parseCodeReview([bot("🤖 DEV-AI · HOÀN THÀNH · QMS-1\nPR: https://evil.example/pull/1", 1)], []);
  assert.deepEqual(v.prs, []);
});

test("dòng 'PR (?): <link>' (bộ chạy không biết repo): repo lấy từ link", () => {
  const v = parseCodeReview([bot("🤖 DEV-AI · HOÀN THÀNH · QMS-1\nPR (?): https://github.com/a/b/pull/3", 1)], []);
  assert.deepEqual(v.prs, [{ repo: "a/b", url: "https://github.com/a/b/pull/3" }]);
});

test("ảnh ghi rõ ai đính kèm: bot (Tester) hay người", () => {
  const v = parseCodeReview([bot(DELIVERY, 1)], [img("tester.png", 2), img("nguoi.png", 3, false)]);
  assert.deepEqual(v.images.map((i) => [i.name, i.byBot]), [["tester.png", true], ["nguoi.png", false]]);
});

const PASS_WITH_UNTESTED = [
  "🤖 TEST-AI · ĐẠT · QMS-12",
  "Đạt AC1, AC2.",
  "",
  UNTESTED_HEADING,
  "- Gửi email thật cho khách",
  "- Thanh toán VNPay",
  "",
  "Ghi chú khác",
].join("\n");

test("mục 'Chưa test được' trong bình luận Tester mới nhất → danh sách tiêu chí, không lẫn đoạn sau", () => {
  const v = parseCodeReview([bot(DELIVERY, 1), botMd(PASS_WITH_UNTESTED, 2)], []);
  assert.deepEqual(v.untested, ["Gửi email thật cho khách", "Thanh toán VNPay"]);
});

test("không có mục 'Chưa test được' → null; mục cũ của lượt Tester trước bị bỏ", () => {
  assert.equal(parseCodeReview([bot(DELIVERY, 1), botMd("🤖 TEST-AI · ĐẠT · QMS-12\nĐạt hết.", 2)], []).untested, null);
  const v = parseCodeReview([bot(DELIVERY, 1), botMd(PASS_WITH_UNTESTED, 2), botMd("🤖 TEST-AI · ĐẠT · QMS-12\nĐạt hết.", 3)], []);
  assert.equal(v.untested, null);
  // Lượt Tester trước lần Dev gửi PR cuối không tính.
  assert.equal(parseCodeReview([botMd(PASS_WITH_UNTESTED, 1), bot(DELIVERY, 2)], []).untested, null);
});

test("untestedItems: tiêu đề dạng ## / **đậm** / có dấu hai chấm, danh sách có số hoặc dòng thường cùng đoạn", () => {
  const cases: [string, string[]][] = [
    [`Đạt.\n\n## ${UNTESTED_HEADING}\n- a\n- b\nKhác`, ["a", "b"]],
    [`Đạt.\n\n**${UNTESTED_HEADING}**\n1. a\n2. b`, ["a", "b"]],
    [`Đạt.\n${UNTESTED_HEADING}:\n- a`, ["a"]],
    [`Đạt.\n\n${UNTESTED_HEADING}\nGửi email thật\nIn hoá đơn`, ["Gửi email thật", "In hoá đơn"]],
    [`Đạt.\n\n${UNTESTED_HEADING}\n\nKhác`, []],
    ["Đạt hết.", []],
  ];
  for (const [md, expected] of cases) assert.deepEqual(untestedItems(markdownToHtml(md)) ?? [], expected, md);
  assert.equal(untestedItems(markdownToHtml("Đạt hết.")), null);
  assert.deepEqual(untestedItems(markdownToHtml(`${UNTESTED_HEADING}\n\nKhác`)), []);
});

test("untestedItems: chữ có ký tự HTML được giải mã, không còn thẻ", () => {
  assert.deepEqual(untestedItems(markdownToHtml(`${UNTESTED_HEADING}\n- Giá < 0 & **âm**`)), ["Giá < 0 & âm"]);
});

test("ảnh bot gắn vai theo bản chạy của bot: UI/UX / Tester; người đính kèm thì không có vai", () => {
  const atts: ReviewAttachment[] = [
    { ...img("uiux.png", 2), uploaderRoles: ["uiux"] },
    { ...img("tester.png", 3), uploaderRoles: ["tester"] },
    { ...img("khong-ro.png", 4), uploaderRoles: [] },
    { ...img("nguoi.png", 5, false), uploaderRoles: ["tester"] },
  ];
  const v = parseCodeReview([bot(DELIVERY, 1)], atts);
  assert.deepEqual(
    v.images.map((i) => [i.name, i.botRole]),
    [["uiux.png", "uiux"], ["tester.png", "tester"], ["khong-ro.png", null], ["nguoi.png", null]],
  );
});

test("imageBotRole: đúng 1 vai kiểm giao diện / thử → vai đó; không có hoặc cả hai → không đoán", () => {
  assert.equal(imageBotRole(["uiux"]), "uiux");
  assert.equal(imageBotRole(["tester", "dev"]), "tester");
  assert.equal(imageBotRole(["uiux", "tester"]), null);
  assert.equal(imageBotRole(["dev"]), null);
  assert.equal(imageBotRole([]), null);
});

test("codeBlockOf: chờ duyệt → Duyệt code + Góp ý; đang gộp → chỉ xem; xong → Yêu cầu sửa tiếp; bước khác → không có khối", () => {
  assert.deepEqual(CODE_BLOCK_STATES, ["ai:cho-duyet-code", "ai:dang-gop", "ai:xong"]);
  assert.deepEqual(codeBlockOf("ai:cho-duyet-code"), { title: "Duyệt code", actions: ["approve", "changes"] });
  assert.deepEqual(codeBlockOf("ai:dang-gop"), { title: "Duyệt code", actions: [] });
  assert.deepEqual(codeBlockOf("ai:xong"), { title: "Code đã gộp", actions: ["follow-up"] });
  for (const s of ["ai:dang-code", "ai:cho-test", "ai:cho-review", null] as const) {
    assert.equal(codeBlockOf(s), null, String(s));
    assert.equal(isCodeBlockState(s), false, String(s));
  }
  for (const s of CODE_BLOCK_STATES) assert.equal(isCodeBlockState(s), true, s);
});

test("reviewBlockOf: gộp hỏng (ai:dang-code + mergeConflict) → khối Duyệt code chỉ xem; không thì như codeBlockOf", () => {
  assert.deepEqual(reviewBlockOf({ state: "ai:dang-code", mergeConflict: { details: ["a"] } }), { title: "Duyệt code", actions: [] });
  assert.equal(reviewBlockOf({ state: "ai:dang-code", mergeConflict: null }), null);
  assert.deepEqual(reviewBlockOf({ state: "ai:cho-duyet-code", mergeConflict: null }), codeBlockOf("ai:cho-duyet-code"));
});
