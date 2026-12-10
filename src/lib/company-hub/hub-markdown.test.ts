import { test } from "node:test";
import assert from "node:assert/strict";
import { markdownToHtml, parseInline, parseMarkdown } from "./hub-markdown";
import { isRichHtml } from "@/lib/feedback-description";
import { HUB_SEED_GUIDES, hubDefaultRoleKeys } from "./hub-seed";
import { SYSTEM_ROLES } from "@/lib/rbac/catalog";

test("markdown: tiêu đề, đoạn, danh sách gạch / số", () => {
  const blocks = parseMarkdown("# Tiêu đề\nDòng 1\ndòng 2\n\n- a\n- b\n1. x\n2. y");
  assert.deepEqual(blocks.map((b) => b.type), ["heading", "paragraph", "list", "list"]);
  assert.deepEqual(blocks[1], { type: "paragraph", inline: [{ type: "text", text: "Dòng 1 dòng 2" }] });
  assert.equal(blocks[2].type === "list" && blocks[2].ordered, false);
  assert.equal(blocks[3].type === "list" && blocks[3].items.length, 2);
});

test("markdown: đậm / mã / link chỉ http(s) — link javascript: thành chữ thường", () => {
  assert.deepEqual(parseInline("Bấm **Lưu** rồi `F5`"), [
    { type: "text", text: "Bấm " },
    { type: "strong", text: "Lưu" },
    { type: "text", text: " rồi " },
    { type: "code", text: "F5" },
  ]);
  assert.deepEqual(parseInline("[Drive](https://drive.google.com/x)"), [{ type: "link", text: "Drive", href: "https://drive.google.com/x" }]);
  assert.deepEqual(parseInline("[xấu](javascript:alert(1))").filter((p) => p.type === "link"), []);
  assert.deepEqual(parseMarkdown(""), []);
});

test("AC7: 3 bài hướng dẫn có sẵn, đúng tên, đọc được trong OS", () => {
  assert.deepEqual(HUB_SEED_GUIDES.map((g) => g.topic), ["Nhập liệu trên OS", "Tìm Mã cũ", "Chọn danh mục"]);
  for (const g of HUB_SEED_GUIDES) assert.ok(parseMarkdown(g.content).length >= 3);
});

test("quyền mặc định: Xem = mọi vai trò nội bộ; Quản lý + Cốt lõi = CEO", () => {
  const internal = SYSTEM_ROLES.filter((r) => !r.isAdmin).map((r) => r.key).sort();
  assert.deepEqual(hubDefaultRoleKeys("companyHub.view").sort(), internal);
  assert.deepEqual(hubDefaultRoleKeys("companyHub.manage"), ["ceo"]);
  assert.deepEqual(hubDefaultRoleKeys("companyHub.core.view"), ["ceo"]);
});

test("OGS-99: markdown cũ → HTML cho trình soạn thảo (đã escape, link chỉ http(s)); kết quả nhận là HTML mới", () => {
  const html = markdownToHtml("# Tiêu đề\nDòng <b>1</b>\n\n- **a**\n- [web](https://x.com)\n1. [xấu](javascript:x)");
  assert.equal(
    html,
    '<h1>Tiêu đề</h1><p>Dòng &lt;b&gt;1&lt;/b&gt;</p><ul><li><p><strong>a</strong></p></li><li><p><a href="https://x.com/" target="_blank" rel="noopener noreferrer">web</a></p></li></ul><ol><li><p>xấu</p></li></ol>',
  );
  assert.ok(isRichHtml(html));
  assert.equal(markdownToHtml(""), "");
  for (const g of HUB_SEED_GUIDES) assert.ok(isRichHtml(markdownToHtml(g.content)), g.seedKey);
});
