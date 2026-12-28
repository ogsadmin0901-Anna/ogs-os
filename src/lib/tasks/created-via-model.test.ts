import { test } from "node:test";
import assert from "node:assert/strict";
import { apiCreatedVia, createdViaOf, isChatGptClient, isCreatedVia } from "./created-via-model";

const base = { agent: false, person: false, mcp: false };

test("created_via: web / app → staff", () => {
  assert.equal(createdViaOf(base), "staff");
});

test("created_via: bot (route agent / làm thay người) → agent", () => {
  assert.equal(createdViaOf({ ...base, agent: true }), "agent");
  assert.equal(createdViaOf({ ...base, person: true }), "agent");
});

test("created_via: MCP — ChatGPT → chatgpt, ứng dụng khác → agent", () => {
  assert.equal(createdViaOf({ ...base, mcp: true, mcpClientName: "ChatGPT" }), "chatgpt");
  assert.equal(createdViaOf({ ...base, mcp: true, mcpClientName: "OpenAI connector" }), "chatgpt");
  assert.equal(createdViaOf({ ...base, mcp: true, mcpClientName: "Claude" }), "agent");
  assert.equal(createdViaOf({ ...base, mcp: true }), "agent");
});

test("created_via: API v1 — ngữ cảnh web tính là agent, MCP giữ nguyên", () => {
  assert.equal(apiCreatedVia("staff"), "agent");
  assert.equal(apiCreatedVia("chatgpt"), "chatgpt");
  assert.equal(apiCreatedVia("agent"), "agent");
});

test("created_via: nhận ra tên ChatGPT, bảng giá trị", () => {
  assert.equal(isChatGptClient("chat gpt"), true);
  assert.equal(isChatGptClient(null), false);
  assert.equal(isCreatedVia("anna"), true);
  assert.equal(isCreatedVia("web"), false);
});
