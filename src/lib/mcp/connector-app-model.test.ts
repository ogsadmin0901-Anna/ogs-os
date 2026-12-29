import { test } from "node:test";
import assert from "node:assert/strict";
import { CONNECTOR_APP, connectorAppOf, parseConnectorApp } from "./connector-app-model";

const client = (name: string, ...redirectUris: string[]) => ({ name, redirectUris });

test("OGS-348: Claude nhận theo địa chỉ quay về claude.ai / claude.com", () => {
  assert.equal(connectorAppOf(client("Claude", "https://claude.ai/api/mcp/auth_callback")), CONNECTOR_APP.claude);
  assert.equal(connectorAppOf(client("anything", "https://claude.com/api/mcp/auth_callback")), CONNECTOR_APP.claude);
  assert.equal(connectorAppOf(client("", "https://www.claude.ai/cb")), CONNECTOR_APP.claude);
});

test("OGS-348: ChatGPT nhận theo địa chỉ quay về chatgpt.com / openai.com", () => {
  assert.equal(connectorAppOf(client("My app", "https://chatgpt.com/connector_platform_oauth_redirect")), CONNECTOR_APP.chatgpt);
  assert.equal(connectorAppOf(client("", "https://platform.openai.com/apps-manage/oauth")), CONNECTOR_APP.chatgpt);
});

test("OGS-348: ChatGPT nhận theo tên ứng dụng đăng ký (ChatGPT / OpenAI, không phân biệt hoa thường)", () => {
  assert.equal(connectorAppOf(client("ChatGPT", "https://example.com/cb")), CONNECTOR_APP.chatgpt);
  assert.equal(connectorAppOf(client("chatgpt connector", "https://example.com/cb")), CONNECTOR_APP.chatgpt);
  assert.equal(connectorAppOf(client("OpenAI", "https://example.com/cb")), CONNECTOR_APP.chatgpt);
});

test("OGS-348: địa chỉ quay về thắng tên tự khai", () => {
  assert.equal(connectorAppOf(client("ChatGPT", "https://claude.ai/api/mcp/auth_callback")), CONNECTOR_APP.claude);
});

test("OGS-348: không nhận ra → Kết nối AI (không hiện nguyên tên tự khai, không tin địa chỉ giả)", () => {
  assert.equal(connectorAppOf(client("Ứng dụng không tên", "https://example.com/cb")), CONNECTOR_APP.unknown);
  assert.equal(connectorAppOf(client("Claude", "http://localhost:6274/oauth/callback")), CONNECTOR_APP.unknown);
  assert.equal(connectorAppOf(client("x", "https://claude.ai.evil.com/cb")), CONNECTOR_APP.unknown);
  assert.equal(connectorAppOf(client("x", "https://notchatgpt.com/cb")), CONNECTOR_APP.unknown);
  assert.equal(connectorAppOf(client("x", "http://chatgpt.com/cb")), CONNECTOR_APP.unknown);
  assert.equal(connectorAppOf(client("chatgptx", "not a url")), CONNECTOR_APP.unknown);
  assert.equal(connectorAppOf(client("x", "https://claude.ai/cb", "https://chatgpt.com/cb")), CONNECTOR_APP.unknown);
  assert.equal(connectorAppOf(null), CONNECTOR_APP.unknown);
});

test("OGS-348: giá trị đã lưu → ứng dụng; lạ → null", () => {
  assert.equal(parseConnectorApp("Claude"), CONNECTOR_APP.claude);
  assert.equal(parseConnectorApp("ChatGPT"), CONNECTOR_APP.chatgpt);
  assert.equal(parseConnectorApp("Kết nối AI"), CONNECTOR_APP.unknown);
  assert.equal(parseConnectorApp("Gemini"), null);
  assert.equal(parseConnectorApp(""), null);
  assert.equal(parseConnectorApp(null), null);
});
