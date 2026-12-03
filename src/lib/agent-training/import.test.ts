import { test } from "node:test";
import assert from "node:assert/strict";
import { draftIssues, duplicateTitles, parseHeading, splitMarkdown } from "./import";

test("splitMarkdown: tách theo '## ', nhãn [Luôn đưa] + loại, dòng '> …' đầu = tóm tắt", () => {
  const md = [
    "## [Luôn đưa] [Quy ước] Báo lỗi trong server action",
    "> Dùng ActionError, không throw Error thường",
    "",
    "Server: `throw new ActionError(\"…\")`.",
    "Client: `actionErrorMessage(err)`.",
    "",
    "## [Bài học] Không dùng select thường",
    "Luôn dùng CustomSelect.",
    "",
    "## Mục không nhãn",
    "Nội dung.",
  ].join("\n");
  const drafts = splitMarkdown(md);
  assert.equal(drafts.length, 3);
  assert.deepEqual(drafts[0], {
    title: "Báo lỗi trong server action",
    summary: "Dùng ActionError, không throw Error thường",
    content: 'Server: `throw new ActionError("…")`.\nClient: `actionErrorMessage(err)`.',
    kind: "CONVENTION",
    pinned: true,
  });
  assert.deepEqual(drafts[1], { title: "Không dùng select thường", summary: null, content: "Luôn dùng CustomSelect.", kind: "LESSON", pinned: false });
  assert.equal(drafts[2].kind, null, "không nhãn loại → null (dùng loại mặc định khi nhập)");
  assert.equal(drafts[2].pinned, false);
});

test("parseHeading: đủ 6 loại, không phân biệt dấu / hoa thường, nhãn lạ giữ lại trong tiêu đề", () => {
  assert.equal(parseHeading("[Quyết định] A").kind, "DECISION");
  assert.equal(parseHeading("[Quy ước] A").kind, "CONVENTION");
  assert.equal(parseHeading("[Bài học] A").kind, "LESSON");
  assert.equal(parseHeading("[Sở thích] A").kind, "PREFERENCE");
  assert.equal(parseHeading("[Thuật ngữ] A").kind, "GLOSSARY");
  assert.equal(parseHeading("[Ghi chú] A").kind, "NOTE");
  assert.deepEqual(parseHeading("[luon dua][QUY UOC]  Tiêu đề  "), { title: "Tiêu đề", kind: "CONVENTION", pinned: true });
  assert.deepEqual(parseHeading("[Quy ước] [API] Gọi /tasks"), { title: "[API] Gọi /tasks", kind: "CONVENTION", pinned: false });
  assert.deepEqual(parseHeading("[Luôn đưa]"), { title: "", kind: null, pinned: true });
});

test("splitMarkdown: đoạn trước '##' đầu = 1 mục riêng, tiêu đề = dòng đầu (bỏ dấu #)", () => {
  const md = "# Kiến thức vai Dev\nĐọc kỹ trước khi làm.\n\n## Mục 1\nNội dung 1";
  const drafts = splitMarkdown(md);
  assert.equal(drafts.length, 2);
  assert.deepEqual(drafts[0], { title: "Kiến thức vai Dev", summary: null, content: "Đọc kỹ trước khi làm.", kind: null, pinned: false });
  assert.equal(drafts[1].title, "Mục 1");
});

test("splitMarkdown: đoạn trước '##' chỉ có ghi chú <!-- --> / dòng trống thì bỏ qua", () => {
  const md = "<!--\nGợi ý: mục cốt lõi nên đánh dấu [Luôn đưa].\n-->\n\n## Mục 1\nNội dung <!-- ghi chú trong dòng --> 1";
  const drafts = splitMarkdown(md);
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].title, "Mục 1");
  assert.equal(drafts[0].content, "Nội dung  1");
});

test("splitMarkdown: không có '##' nào = 1 mục; trống = không mục nào", () => {
  const drafts = splitMarkdown("Luôn chạy test trước khi gửi\r\nKhông gửi khi tsc còn lỗi.");
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].title, "Luôn chạy test trước khi gửi");
  assert.equal(drafts[0].content, "Không gửi khi tsc còn lỗi.");
  assert.deepEqual(splitMarkdown(""), []);
  assert.deepEqual(splitMarkdown("  \n<!-- chỉ ghi chú -->\n"), []);
});

test("splitMarkdown: '###' và '##' trong khối code không tách mục", () => {
  const md = "## Mục 1\n### Chi tiết\nA\n```md\n## không phải mục\n```\nB\n## Mục 2\nC";
  const drafts = splitMarkdown(md);
  assert.equal(drafts.length, 2);
  assert.equal(drafts[0].content, "### Chi tiết\nA\n```md\n## không phải mục\n```\nB");
  assert.equal(drafts[1].content, "C");
});

test("splitMarkdown: chỉ dòng '>' ĐẦU TIÊN là tóm tắt; '>' giữa nội dung giữ nguyên; dòng '---' cuối mục bị bỏ", () => {
  const md = "## A\n\n> Tóm tắt A\n> vẫn là trích dẫn\nThân\n\n---\n\n## B\nThân B\n> trích dẫn giữa\n";
  const [a, b] = splitMarkdown(md);
  assert.equal(a.summary, "Tóm tắt A");
  assert.equal(a.content, "> vẫn là trích dẫn\nThân");
  assert.equal(b.summary, null);
  assert.equal(b.content, "Thân B\n> trích dẫn giữa");
});

test("duplicateTitles: trùng tiêu đề không phân biệt dấu / hoa thường / khoảng trắng", () => {
  const drafts = splitMarkdown("## Báo lỗi\nA\n## Khác\nB\n## bao  LOI\nC\n## Khác\nD\n## Riêng\nE");
  assert.deepEqual(duplicateTitles(drafts), [
    { title: "Báo lỗi", indexes: [0, 2] },
    { title: "Khác", indexes: [1, 3] },
  ]);
  assert.deepEqual(duplicateTitles(splitMarkdown("## A\nx\n## B\ny")), []);
});

test("draftIssues: mục có bí mật bị đánh dấu; thiếu tiêu đề / nội dung, quá dài cũng báo", () => {
  const [secret, empty, ok] = splitMarkdown(
    "## Token bot\nDùng qmsa_abcdefghijklmnop123 để gọi\n## [Luôn đưa]\n\n## Ổn\nNội dung ổn",
  );
  assert.ok(draftIssues(secret).some((i) => i.includes("token agent QMS")));
  const emptyIssues = draftIssues(empty);
  assert.ok(emptyIssues.some((i) => i.includes("tiêu đề")));
  assert.ok(emptyIssues.some((i) => i.includes("nội dung")));
  assert.deepEqual(draftIssues(ok), []);
  assert.ok(draftIssues({ ...ok, title: "x".repeat(201) }).some((i) => i.includes("200")));
  assert.ok(draftIssues({ ...ok, content: "x".repeat(4001) }).some((i) => i.includes("4000")));
  assert.ok(draftIssues({ ...ok, summary: "x".repeat(301) }).some((i) => i.includes("300")));
});
