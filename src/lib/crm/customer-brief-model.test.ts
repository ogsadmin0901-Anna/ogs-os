import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BRIEF_AGENT_TRUNCATED,
  BRIEF_MAX_HTML,
  briefAgentFileName,
  briefAgentMarkdown,
  cleanBriefInput,
  decideBriefSave,
  uniqueCustomerIds,
} from "./customer-brief-model";

test("decideBriefSave: chưa có brief", () => {
  assert.equal(decideBriefSave(null, null, "<p>x</p>"), "save");
  assert.equal(decideBriefSave(null, null, "<p></p>"), "unchanged");
  // Đang soạn khi chưa có bản nào mà người khác vừa tạo bản 1 → conflict.
  assert.equal(decideBriefSave({ content: "<p>B</p>", currentVersionId: "v1" }, null, "<p>A</p>"), "conflict");
});

test("decideBriefSave: có bản mới hơn → conflict, không đổi → unchanged, khác → save", () => {
  const current = { content: "<p>x</p>", currentVersionId: "v2" };
  assert.equal(decideBriefSave(current, "v1", "<p>y</p>"), "conflict");
  assert.equal(decideBriefSave(current, "v2", "<p>x</p><p></p>"), "unchanged");
  assert.equal(decideBriefSave(current, "v2", "<p>y</p>"), "save");
  assert.equal(decideBriefSave(current, "v2", "<p></p>"), "save");
});

test("cleanBriefInput: bỏ ảnh, chặn kiểu lạ / quá dài", () => {
  assert.equal(cleanBriefInput('<p>a<img src="x">b</p> '), "<p>ab</p>");
  assert.equal(cleanBriefInput(123), null);
  assert.equal(cleanBriefInput("x".repeat(BRIEF_MAX_HTML + 1)), null);
});

test("briefAgentFileName", () => {
  assert.equal(briefAgentFileName("Conron/Elmich"), "Brief khách hàng – Conron Elmich.md");
  assert.equal(briefAgentFileName("  "), "Brief khách hàng – ?.md");
});

test("briefAgentMarkdown: trống → null, dài → cắt + (đã cắt)", () => {
  assert.equal(briefAgentMarkdown(null), null);
  assert.equal(briefAgentMarkdown("<p></p>"), null);
  assert.deepEqual(briefAgentMarkdown("<h2>Mục tiêu</h2><p>Tăng đơn</p>"), { contentMd: "## Mục tiêu\n\nTăng đơn", truncated: false });
  const long = briefAgentMarkdown(`<p>${"a".repeat(9000)}</p>`, 8000);
  assert.ok(long);
  assert.equal(long.truncated, true);
  assert.ok(long.contentMd.endsWith(`\n\n${BRIEF_AGENT_TRUNCATED}`));
  assert.equal(long.contentMd.length, 8000 + 2 + BRIEF_AGENT_TRUNCATED.length);
});

test("uniqueCustomerIds: bỏ trùng / rỗng, giới hạn", () => {
  assert.deepEqual(uniqueCustomerIds(["a", null, "b", "a", undefined, "c"], 2), ["a", "b"]);
});
