// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/lib/intake-brief.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { proposalDescriptionHtml } from "./intake-brief";

test("mỗi dòng không trống thành 1 đoạn <p>, giữ thứ tự", () => {
  assert.equal(proposalDescriptionHtml("Chủ sân\nĐối soát tay"), "<p>Chủ sân</p><p>Đối soát tay</p>");
});

test("bỏ dòng trống + khoảng trắng đầu/cuối; trống → null", () => {
  assert.equal(proposalDescriptionHtml("  Dòng 1 \r\n\r\n   \n Dòng 2"), "<p>Dòng 1</p><p>Dòng 2</p>");
  assert.equal(proposalDescriptionHtml("\n \n"), null);
  assert.equal(proposalDescriptionHtml(""), null);
  assert.equal(proposalDescriptionHtml(null), null);
  assert.equal(proposalDescriptionHtml(undefined), null);
});

test("escape HTML — không nhận thẻ từ client", () => {
  assert.equal(
    proposalDescriptionHtml("<b>Dòng 2</b> & \"x\" 'y'"),
    "<p>&lt;b&gt;Dòng 2&lt;/b&gt; &amp; &quot;x&quot; &#39;y&#39;</p>",
  );
});
