import { test } from "node:test";
import assert from "node:assert/strict";
import { AGENT_TOKEN_PREFIX, bearerToken, generateAgentToken, hashAgentToken } from "./token-format";

const TOKEN = AGENT_TOKEN_PREFIX + "A".repeat(43);

test("token sinh ra có tiền tố, hash khớp, mỗi lần một khác, qua được bearerToken", () => {
  const a = generateAgentToken();
  const b = generateAgentToken();
  assert.ok(a.token.startsWith(AGENT_TOKEN_PREFIX));
  assert.equal(a.token.length, 48);
  assert.equal(a.tokenHash, hashAgentToken(a.token));
  assert.ok(a.token.startsWith(a.prefix));
  assert.notEqual(a.token, b.token);
  assert.equal(bearerToken(`Bearer ${a.token}`), a.token);
});

test("hashAgentToken ổn định, 64 ký tự hex, khác token thì khác hash", () => {
  assert.equal(hashAgentToken(TOKEN), hashAgentToken(TOKEN));
  assert.match(hashAgentToken(TOKEN), /^[0-9a-f]{64}$/);
  assert.notEqual(hashAgentToken(TOKEN), hashAgentToken(AGENT_TOKEN_PREFIX + "B".repeat(43)));
});

test("bearerToken chỉ nhận đúng khuôn", () => {
  assert.equal(bearerToken(`Bearer ${TOKEN}`), TOKEN);
  assert.equal(bearerToken(`bearer   ${TOKEN}`), TOKEN);
  assert.equal(bearerToken(TOKEN), null);
  assert.equal(bearerToken("Bearer abc"), null);
  assert.equal(bearerToken("Bearer sk_live_" + "x".repeat(40)), null);
  assert.equal(bearerToken(null), null);
});
