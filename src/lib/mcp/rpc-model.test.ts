import { test } from "node:test";
import assert from "node:assert/strict";
import { RPC, initializeResult, isAllowedOrigin, negotiateVersion, parseMessage, toolResult } from "./rpc-model";

test("parseMessage accepts requests and notifications", () => {
  const req = parseMessage({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  assert.deepEqual(req, { ok: true, value: { id: 1, method: "tools/list", params: undefined } });
  const note = parseMessage({ jsonrpc: "2.0", method: "notifications/initialized" });
  assert.ok(note.ok && note.value.id === undefined);
});

test("parseMessage rejects bad envelopes with -32600 and keeps id", () => {
  const r = parseMessage({ jsonrpc: "1.0", id: "a", method: "x" });
  assert.ok(!r.ok && "error" in r.response && r.response.error.code === RPC.INVALID_REQUEST && r.response.id === "a");
  const p = parseMessage({ jsonrpc: "2.0", id: 2, method: "x", params: [1] });
  assert.ok(!p.ok && "error" in p.response && p.response.error.code === RPC.INVALID_PARAMS);
});

test("negotiateVersion echoes supported versions, else latest", () => {
  assert.equal(negotiateVersion("2025-06-18"), "2025-06-18");
  assert.equal(negotiateVersion("2099-01-01"), "2025-11-25");
  assert.equal(negotiateVersion(undefined), "2025-11-25");
  assert.equal(initializeResult({ protocolVersion: "2025-03-26" }).protocolVersion, "2025-03-26");
});

test("toolResult wraps data and flags errors", () => {
  assert.deepEqual(toolResult("hỏng", true), { content: [{ type: "text", text: "hỏng" }], isError: true });
  assert.equal(toolResult({ a: 1 }).content[0].text, '{\n "a": 1\n}');
});

test("isAllowedOrigin: no origin ok, own origin and exact Claude origins ok, others blocked", () => {
  const origins = ["https://claude.ai", "https://claude.com"];
  assert.equal(isAllowedOrigin(null, "https://os.x", origins), true);
  assert.equal(isAllowedOrigin("https://os.x", "https://os.x", origins), true);
  assert.equal(isAllowedOrigin("https://claude.ai", "https://os.x", origins), true);
  assert.equal(isAllowedOrigin("https://sub.claude.ai", "https://os.x", origins), false);
  assert.equal(isAllowedOrigin("https://evil.com", "https://os.x", origins), false);
  assert.equal(isAllowedOrigin("garbage", "https://os.x", origins), false);
});
