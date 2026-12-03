import { test } from "node:test";
import assert from "node:assert/strict";
import { AGENT_GUIDE_TEXT_MAX, AgentGuideInputError, agentGuideActivityValue, parseAgentGuide } from "./agent-guide-model";

test("parseAgentGuide: rỗng / thẻ trống → null; giữ nguyên HTML có chữ hoặc ảnh", () => {
  assert.equal(parseAgentGuide(null), null);
  assert.equal(parseAgentGuide(""), null);
  assert.equal(parseAgentGuide("<p></p><p> </p>"), null);
  assert.equal(parseAgentGuide("  <p>Sửa ở repo admin trước</p> "), "<p>Sửa ở repo admin trước</p>");
  assert.equal(parseAgentGuide('<p><img src="https://x/a.png"></p>'), '<p><img src="https://x/a.png"></p>');
});

test("parseAgentGuide: quá số ký tự chữ / sai kiểu → lỗi dễ hiểu", () => {
  assert.doesNotThrow(() => parseAgentGuide(`<p>${"a".repeat(AGENT_GUIDE_TEXT_MAX)}</p>`));
  assert.throws(() => parseAgentGuide(`<p>${"a".repeat(AGENT_GUIDE_TEXT_MAX + 1)}</p>`), (err: unknown) => err instanceof AgentGuideInputError && /tối đa 20\.000/.test(err.message));
  assert.throws(() => parseAgentGuide(42), AgentGuideInputError);
});

test("agentGuideActivityValue: 120 ký tự đầu, xoá → null, chỉ ảnh → (ảnh / bảng)", () => {
  assert.equal(agentGuideActivityValue(null), null);
  assert.equal(agentGuideActivityValue("<p>Luồng: admin</p><p>→ app</p>"), "Luồng: admin → app");
  assert.equal(agentGuideActivityValue(`<p>${"x".repeat(200)}</p>`)?.length, 118);
  assert.equal(agentGuideActivityValue('<img src="a">'), "(ảnh / bảng)");
});
