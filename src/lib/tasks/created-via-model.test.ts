import { test } from "node:test";
import assert from "node:assert/strict";
import { CONNECTOR_APP } from "../mcp/connector-app-model";
import { apiCreatedVia, createdViaOf, isCreatedVia } from "./created-via-model";

const base = { agent: false, person: false, mcp: false };

test("created_via: web / app → staff", () => {
  assert.equal(createdViaOf(base), "staff");
});

test("created_via: bot (route agent / làm thay người) → agent", () => {
  assert.equal(createdViaOf({ ...base, agent: true }), "agent");
  assert.equal(createdViaOf({ ...base, person: true }), "agent");
});

test("created_via: MCP — ChatGPT → chatgpt, ứng dụng khác → agent", () => {
  assert.equal(createdViaOf({ ...base, mcp: true, mcpApp: CONNECTOR_APP.chatgpt }), "chatgpt");
  assert.equal(createdViaOf({ ...base, mcp: true, mcpApp: CONNECTOR_APP.claude }), "agent");
  assert.equal(createdViaOf({ ...base, mcp: true, mcpApp: CONNECTOR_APP.unknown }), "agent");
  assert.equal(createdViaOf({ ...base, mcp: true }), "agent");
});

test("created_via: API v1 — ngữ cảnh web tính là agent, MCP giữ nguyên", () => {
  assert.equal(apiCreatedVia("staff"), "agent");
  assert.equal(apiCreatedVia("chatgpt"), "chatgpt");
  assert.equal(apiCreatedVia("agent"), "agent");
});

test("created_via: bảng giá trị", () => {
  assert.equal(isCreatedVia("anna"), true);
  assert.equal(isCreatedVia("web"), false);
});
