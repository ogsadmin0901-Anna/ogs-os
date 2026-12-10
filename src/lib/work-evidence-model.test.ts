import { test } from "node:test";
import assert from "node:assert/strict";
import { evidenceCommentHtml, evidenceErrors, hasEvidenceErrors, normalizeEvidenceLink, resultLinksWithEvidence } from "./work-evidence-model";

test("link bằng chứng: chỉ http(s), thiếu https:// thì tự thêm", () => {
  assert.equal(normalizeEvidenceLink("https://drive.google.com/x"), "https://drive.google.com/x");
  assert.equal(normalizeEvidenceLink("  tiktok.com/@shop/live "), "https://tiktok.com/@shop/live");
  assert.equal(normalizeEvidenceLink("javascript:alert(1)"), null);
  assert.equal(normalizeEvidenceLink("ftp://a.com/x"), null);
  assert.equal(normalizeEvidenceLink("không phải link"), null);
  assert.equal(normalizeEvidenceLink("abc"), null);
});

test("phải có ghi chú hoặc link; link sai báo lỗi riêng", () => {
  assert.equal(evidenceErrors({ note: "  ", link: "" }).form, "Nhập ghi chú hoặc link bằng chứng");
  assert.equal(hasEvidenceErrors(evidenceErrors({ note: "Đã livestream 2 giờ" })), false);
  assert.equal(hasEvidenceErrors(evidenceErrors({ link: "https://a.vn/b" })), false);
  assert.match(evidenceErrors({ link: "javascript:alert(1)" }).link ?? "", /Link không hợp lệ/);
  assert.match(evidenceErrors({ note: "x".repeat(2001) }).note ?? "", /tối đa 2000/);
});

test("bình luận mở đầu bằng nhãn Bằng chứng, escape ký tự đặc biệt, link bấm được", () => {
  const html = evidenceCommentHtml({ note: "Dòng 1 <b>\nDòng 2\n\nĐoạn 2", link: "a.vn/x?y=1&z=2" });
  assert.ok(html.startsWith("<p><strong>Bằng chứng</strong></p>"));
  assert.ok(html.includes("<p>Dòng 1 &lt;b&gt;<br>Dòng 2</p><p>Đoạn 2</p>"));
  assert.ok(html.includes('<a href="https://a.vn/x?y=1&amp;z=2" target="_blank" rel="noopener noreferrer nofollow">'));
  assert.equal(evidenceCommentHtml({ note: "Chỉ ghi chú" }), "<p><strong>Bằng chứng</strong></p><p>Chỉ ghi chú</p>");
});

test("link bằng chứng ghi thêm vào Link kết quả: bỏ trùng, không vượt giới hạn", () => {
  assert.deepEqual(resultLinksWithEvidence(["https://a.vn/1"], "b.vn/2", 20), ["https://a.vn/1", "https://b.vn/2"]);
  assert.equal(resultLinksWithEvidence(["https://b.vn/2"], " https://b.vn/2 ", 20), null);
  assert.equal(resultLinksWithEvidence(["https://a.vn/1", "https://a.vn/2"], "https://c.vn/3", 2), null);
  assert.equal(resultLinksWithEvidence([], "", 20), null);
  assert.equal(resultLinksWithEvidence([], "javascript:alert(1)", 20), null);
});
