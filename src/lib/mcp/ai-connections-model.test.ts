import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AUDIT_ACTIONS, isKnownAuditAction, sanitizeAuditValue } from "@/lib/audit/audit-model";
import { CONNECTOR_APP } from "@/lib/mcp/connector-app-model";
import {
  AI_AUDIT_ATTEMPT,
  AI_CONNECTION_MSG,
  GRANT_ID_PATTERN,
  aiAuditHiddenWhere,
  aiDisconnectNotice,
  groupAiConnections,
  isAiConnectionAuditRow,
  matchesAiConnectionFilter,
  withoutAiConnection,
  type ActiveGrantRow,
} from "./ai-connections-model";

const claude = { name: "Claude", redirectUris: ["https://claude.ai/api/mcp/auth_callback"] };
const chatgpt = { name: "x", redirectUris: ["https://chatgpt.com/connector_platform_oauth_redirect"] };
const odd = { name: "Tool lạ của tôi", redirectUris: ["https://example.com/cb"] };

const row = (id: string, userId: string, day: number, client: ActiveGrantRow["client"], lastUsedDay: number | null = null): ActiveGrantRow => ({
  id,
  userId,
  createdAt: new Date(Date.UTC(2026, 11, day)),
  lastUsedAt: lastUsedDay === null ? null : new Date(Date.UTC(2026, 11, lastUsedDay, 9)),
  client,
});

test("AC1: 2 kết nối đang nối của 1 người → 2 chip (mới nhất trước), đúng ngày kết nối / lần dùng, chưa dùng = null", () => {
  const map = groupAiConnections([row("g1aaaaaaaaaa", "u1", 10, claude, 12), row("g2aaaaaaaaaa", "u1", 20, chatgpt), row("g3aaaaaaaaaa", "u2", 5, odd, 6)]);
  assert.deepEqual(Object.keys(map).sort(), ["u1", "u2"]);
  assert.deepEqual(
    map.u1.map((c) => c.app),
    [CONNECTOR_APP.chatgpt, CONNECTOR_APP.claude],
  );
  assert.equal(map.u1[1].connectedAt, "2026-12-10T00:00:00.000Z");
  assert.equal(map.u1[1].lastUsedAt, "2026-12-12T09:00:00.000Z");
  assert.equal(map.u1[0].lastUsedAt, null);
  // AI lạ → "Kết nối AI", không hiện tên tự khai.
  assert.equal(map.u2[0].app, CONNECTOR_APP.unknown);
});

test("AC7: dữ liệu trả ra chỉ có mã kết nối, tên AI, ngày — không token, client_id, tên tự khai, địa chỉ quay về", () => {
  const map = groupAiConnections([row("g1aaaaaaaaaa", "u1", 10, odd)]);
  assert.deepEqual(Object.keys(map.u1[0]).sort(), ["app", "connectedAt", "id", "lastUsedAt"]);
  const json = JSON.stringify(map);
  assert.ok(!json.includes("example.com") && !json.includes("Tool lạ"));
});

test("AC2: lọc Tất cả / Đã kết nối / Chưa kết nối", () => {
  const some = [{ id: "g", app: CONNECTOR_APP.claude, connectedAt: "", lastUsedAt: null }];
  assert.equal(matchesAiConnectionFilter(some, "connected"), true);
  assert.equal(matchesAiConnectionFilter(some, "notConnected"), false);
  assert.equal(matchesAiConnectionFilter(undefined, "connected"), false);
  assert.equal(matchesAiConnectionFilter([], "notConnected"), true);
  assert.equal(matchesAiConnectionFilter(undefined, "all"), true);
  assert.equal(matchesAiConnectionFilter(some, "all"), true);
});

test("ngắt xong: dòng biến mất; người hết kết nối → Chưa kết nối", () => {
  const map = groupAiConnections([row("g1aaaaaaaaaa", "u1", 10, claude), row("g2aaaaaaaaaa", "u1", 20, chatgpt)]);
  const once = withoutAiConnection(map, "u1", "g2aaaaaaaaaa");
  assert.deepEqual(once.u1.map((c) => c.id), ["g1aaaaaaaaaa"]);
  assert.equal(map.u1.length, 2, "không sửa map cũ");
  const twice = withoutAiConnection(once, "u1", "g1aaaaaaaaaa");
  assert.equal("u1" in twice, false);
  assert.equal(matchesAiConnectionFilter(twice.u1, "notConnected"), true);
});

test("mã kết nối: cuid2 thường, không nhận object / chuỗi lạ", () => {
  assert.ok(GRANT_ID_PATTERN.test("cm1abcdefghijklmnopqrstu"));
  assert.ok(!GRANT_ID_PATTERN.test("abc"));
  assert.ok(!GRANT_ID_PATTERN.test("DROP TABLE x"));
});

test("AC3: dòng nhật ký ngắt kết nối AI ghi đủ: tên AI (người làm / người bị ngắt / lúc nào ở cột của dòng) — không bị lọc mất", () => {
  assert.ok(isKnownAuditAction(AUDIT_ACTIONS.mcpGrantRevoke));
  assert.deepEqual(sanitizeAuditValue({ app: CONNECTOR_APP.claude }), { app: "Claude" });
  assert.equal(AI_AUDIT_ATTEMPT.revoke, AUDIT_ACTIONS.mcpGrantRevoke);
});

test("AC6: dòng AI (ngắt kết nối AI + từ chối của 2 action AI) bị lọc cho người không phải CEO; dòng khác giữ", () => {
  assert.equal(isAiConnectionAuditRow({ action: AUDIT_ACTIONS.mcpGrantRevoke, after: { app: "Claude" } }), true);
  assert.equal(isAiConnectionAuditRow({ action: AUDIT_ACTIONS.accessDenied, after: { attempted: AI_AUDIT_ATTEMPT.list, reason: AI_CONNECTION_MSG.ceoOnly } }), true);
  assert.equal(isAiConnectionAuditRow({ action: AUDIT_ACTIONS.accessDenied, after: { attempted: AI_AUDIT_ATTEMPT.revoke } }), true);
  // Từ chối khác (OGS-421) và dòng thường vẫn hiện.
  assert.equal(isAiConnectionAuditRow({ action: AUDIT_ACTIONS.accessDenied, after: { attempted: "user.role.set" } }), false);
  assert.equal(isAiConnectionAuditRow({ action: AUDIT_ACTIONS.accessDenied, after: null }), false);
  assert.equal(isAiConnectionAuditRow({ action: AUDIT_ACTIONS.userLock, after: null }), false);
  // Điều kiện truy vấn bỏ đúng 2 loại dòng.
  assert.deepEqual(aiAuditHiddenWhere(), {
    AND: [
      { action: { not: "mcp.grant.revoke" } },
      { NOT: { action: "access.denied", after: { path: ["attempted"], string_starts_with: "mcp." } } },
    ],
  });
});

test("thông báo cho người bị ngắt: nêu tên AI, mở Hồ sơ → Ứng dụng đã kết nối để tự kết nối lại", () => {
  const n = aiDisconnectNotice(CONNECTOR_APP.claude);
  assert.ok(n.message.includes("Claude"));
  assert.ok(n.link.startsWith("/profile"));
  assert.ok(n.title.length <= 255);
});

test("AC4 / AC6 (nối dây): 2 action CEO kiểm quyền ở máy chủ + ghi access.denied; khối Lịch sử lọc dòng AI theo 1 hàm kiểm CEO", () => {
  const root = process.cwd();
  const actions = readFileSync(join(root, "src/actions/mcp-oauth.ts"), "utf8");
  for (const name of ["listUserAiConnections", "disconnectUserAiConnection"]) {
    const body = actions.slice(actions.indexOf(`export async function ${name}`));
    const head = body.slice(0, body.indexOf("\n}\n"));
    assert.match(head, /requireAiConnectionManager\(session, AI_AUDIT_ATTEMPT\.(list|revoke)/, name);
  }
  const server = readFileSync(join(root, "src/lib/mcp/ai-connections-server.ts"), "utf8");
  assert.match(server, /return isSystemCeoUser\(userId\)/);
  assert.match(server, /writeDeniedAudit\(/);
  const history = readFileSync(join(root, "src/actions/audit-history.ts"), "utf8");
  assert.equal((history.match(/hideAiConnections = !\(await canManageAiConnections\(session\.user\.id\)\)/g) ?? []).length, 2);
  // Hồ sơ (AC5): action của chính mình giữ nguyên — không kiểm CEO.
  const own = actions.slice(actions.indexOf("export async function disconnectMcpConnection"));
  assert.ok(!own.slice(0, own.indexOf("\n}\n")).includes("requireAiConnectionManager"));
});
