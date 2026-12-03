import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  DEFAULT_REDIRECT_URIS,
  checkAuthorizeParams,
  cleanClientName,
  clientLabel,
  isAllowedRedirectUri,
  originsOf,
  parseRegisterBody,
  parseTokenBody,
  redirectUrisFromEnv,
  redirectWith,
  verifyPkce,
  wwwAuthenticate,
} from "./oauth-model";
import { safeNextPath } from "./next-path";

const ALLOWED = DEFAULT_REDIRECT_URIS;
const CLAUDE_CB = "https://claude.ai/api/mcp/auth_callback";

test("verifyPkce accepts the matching S256 challenge and rejects others", () => {
  const verifier = "a".repeat(43) + "-._~xyz";
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  assert.equal(verifyPkce(verifier, challenge), true);
  assert.equal(verifyPkce(verifier + "b", challenge), false);
  assert.equal(verifyPkce("short", createHash("sha256").update("short").digest("base64url")), false);
});

test("redirect uris: only the exact Claude callbacks; localhost only when allowed", () => {
  assert.equal(isAllowedRedirectUri(CLAUDE_CB, ALLOWED, false), true);
  assert.equal(isAllowedRedirectUri("https://claude.com/api/mcp/auth_callback", ALLOWED, false), true);
  // cùng host nhưng đường dẫn / subdomain khác → không nhận
  assert.equal(isAllowedRedirectUri("https://claude.ai/other", ALLOWED, false), false);
  assert.equal(isAllowedRedirectUri("https://api.claude.com/api/mcp/auth_callback", ALLOWED, false), false);
  assert.equal(isAllowedRedirectUri(`${CLAUDE_CB}?x=1`, ALLOWED, false), false);
  assert.equal(isAllowedRedirectUri("https://evil.com/cb", ALLOWED, false), false);
  assert.equal(isAllowedRedirectUri("https://claude.ai.evil.com/api/mcp/auth_callback", ALLOWED, false), false);
  assert.equal(isAllowedRedirectUri("http://claude.ai/api/mcp/auth_callback", ALLOWED, false), false);
  assert.equal(isAllowedRedirectUri("https://user:pw@claude.ai/api/mcp/auth_callback", ALLOWED, false), false);
  assert.equal(isAllowedRedirectUri("javascript:alert(1)", ALLOWED, false), false);
  assert.equal(isAllowedRedirectUri("http://localhost:6274/oauth/callback", ALLOWED, false), false);
  assert.equal(isAllowedRedirectUri("http://localhost:6274/oauth/callback", ALLOWED, true), true);
  assert.equal(isAllowedRedirectUri("http://evil.com/cb", ALLOWED, true), false);
});

test("redirectUrisFromEnv defaults to the Claude callbacks and drops non-https entries", () => {
  assert.deepEqual(redirectUrisFromEnv(undefined), [...DEFAULT_REDIRECT_URIS]);
  assert.deepEqual(redirectUrisFromEnv(" https://x.example/cb , http://y.example/cb, rác "), ["https://x.example/cb"]);
  assert.deepEqual(redirectUrisFromEnv("rác"), [...DEFAULT_REDIRECT_URIS]);
  assert.deepEqual(originsOf(DEFAULT_REDIRECT_URIS), ["https://claude.ai", "https://claude.com"]);
});

test("client names are cleaned and never trusted on the consent screen", () => {
  assert.equal(cleanClientName("  Cla\u202eude\u0000  \n x "), "Claude x");
  assert.equal([...cleanClientName("😀".repeat(300))].length, 200);
  assert.deepEqual(clientLabel(CLAUDE_CB, "Ngân hàng của bạn"), { label: "Claude", host: "claude.ai", selfDeclared: false });
  const local = clientLabel("http://localhost:6274/cb", "Claude");
  assert.ok(local.selfDeclared && local.label.includes("tự đăng ký"));
});

test("parseRegisterBody validates redirect uris and auth method", () => {
  const ok = parseRegisterBody({ client_name: " Claude ", redirect_uris: [CLAUDE_CB, CLAUDE_CB] }, ALLOWED, false);
  assert.deepEqual(ok, { ok: true, value: { name: "Claude", redirectUris: [CLAUDE_CB] } });
  assert.equal(parseRegisterBody({ redirect_uris: ["https://evil.com/x"] }, ALLOWED, false).ok, false);
  assert.equal(parseRegisterBody({ redirect_uris: [] }, ALLOWED, false).ok, false);
  assert.equal(parseRegisterBody({ redirect_uris: [CLAUDE_CB], token_endpoint_auth_method: "client_secret_basic" }, ALLOWED, false).ok, false);
  assert.equal(parseRegisterBody("x", ALLOWED, false).ok, false);
});

const client = { id: "mcpc_1", redirectUris: [CLAUDE_CB] };
const params = (o: Record<string, string>) => (k: string) => o[k] ?? null;
const yes = () => true;
const good = { client_id: "mcpc_1", redirect_uri: CLAUDE_CB, response_type: "code", code_challenge: "x".repeat(43), code_challenge_method: "S256", state: "st" };

test("authorize: unknown client or redirect mismatch is fatal (no redirect)", () => {
  assert.deepEqual(checkAuthorizeParams(params(good), null, yes).ok, false);
  const r = checkAuthorizeParams(params({ ...good, redirect_uri: "https://claude.ai/other" }), client, yes);
  assert.equal(r.ok === false && r.fatal, true);
  // địa chỉ đã đăng ký nhưng cấu hình hiện tại không còn cho phép → cũng dừng, không chuyển hướng
  const stale = checkAuthorizeParams(params(good), client, () => false);
  assert.equal(stale.ok === false && stale.fatal, true);
});

test("authorize: missing PKCE redirects back with error", () => {
  const r = checkAuthorizeParams(params({ ...good, code_challenge_method: "plain" }), client, yes);
  assert.ok(!r.ok && !r.fatal && r.error === "invalid_request" && r.state === "st");
  const ok = checkAuthorizeParams(params(good), client, yes);
  assert.ok(ok.ok && ok.value.codeChallenge === good.code_challenge);
});

test("redirectWith keeps existing query and skips nulls", () => {
  assert.equal(redirectWith("https://claude.ai/cb?x=1", { code: "c", state: null }), "https://claude.ai/cb?x=1&code=c");
});

test("parseTokenBody handles both grants", () => {
  assert.equal(parseTokenBody(params({ grant_type: "authorization_code", client_id: "c", code: "k", code_verifier: "v", redirect_uri: "r" })).ok, true);
  assert.equal(parseTokenBody(params({ grant_type: "refresh_token", client_id: "c", refresh_token: "t" })).ok, true);
  const bad = parseTokenBody(params({ grant_type: "password", client_id: "c" }));
  assert.ok(!bad.ok && bad.error === "unsupported_grant_type");
  assert.equal(parseTokenBody(params({ grant_type: "refresh_token" })).ok, false);
});

test("wwwAuthenticate points at the resource metadata", () => {
  assert.equal(wwwAuthenticate("https://os.x"), 'Bearer resource_metadata="https://os.x/.well-known/oauth-protected-resource/api/mcp"');
});

test("safeNextPath only allows the internal authorize page", () => {
  assert.equal(safeNextPath("/oauth/authorize?client_id=x"), "/oauth/authorize?client_id=x");
  assert.equal(safeNextPath("/calendar"), null);
  assert.equal(safeNextPath("//evil.com/oauth/authorize?x"), null);
  assert.equal(safeNextPath("https://evil.com/oauth/authorize?x"), null);
  assert.equal(safeNextPath("/oauth/authorize?x=\\evil"), null);
  assert.equal(safeNextPath(null), null);
});
