import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AUDIT_ACTIONS, isKnownAuditAction, sanitizeAuditValue } from "@/lib/audit/audit-model";
import { mobileLoginAtMs } from "@/lib/users/password-reset-model";
import {
  APP_DEVICE_LABEL,
  LAST_SEEN_THROTTLE_MS,
  LOGIN_SESSION_AUDIT_ATTEMPT,
  LOGIN_SESSION_ID_PATTERN,
  LOGIN_SESSION_KIND,
  LOGIN_SESSION_TTL_MS,
  UNKNOWN_DEVICE_CODE,
  USER_AGENT_MAX,
  appSessionKey,
  clampUserAgent,
  deviceLabel,
  groupOpenSessions,
  isLoginSessionAuditRow,
  isLoginSessionOpen,
  loginSessionAuditHiddenWhere,
  matchesLoginSessionFilter,
  revokeAuditAfter,
  sessionLoginAt,
  shouldTouchLastSeen,
  webSessionKey,
  withoutLoginSession,
  type LoginSessionRow,
  type SessionOwner,
} from "./login-session-model";

const NOW = Date.UTC(2027, 0, 1, 9, 0, 0);
const MIN = 60_000;
const DAY = 24 * 60 * MIN;

const CHROME_WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const SAFARI_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const EDGE_WIN = `${CHROME_WIN} Edg/131.0.0.0`;
const COCCOC_MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) coc_coc_browser/124.0.0 Chrome/118.0.0.0 Safari/537.36";
const FIREFOX_LINUX = "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0";
const OKHTTP = "okhttp/4.12.0";

const active: SessionOwner = { accountStatus: "ACTIVE", passwordResetAt: null };

const row = (over: Partial<LoginSessionRow> & Pick<LoginSessionRow, "id" | "userId">): LoginSessionRow => ({
  kind: LOGIN_SESSION_KIND.web,
  userAgent: CHROME_WIN,
  loginAt: new Date(NOW - 2 * DAY),
  lastSeenAt: new Date(NOW - 10 * MIN),
  revokedAt: null,
  ...over,
});

test("khoá phiên: web theo mốc đăng nhập (ms); phiên rất cũ không có mốc → chung 1 khoá; app theo lúc cấp token (giây)", () => {
  assert.equal(webSessionKey(1767225600123), "web:1767225600123");
  assert.equal(webSessionKey(undefined), "web:0");
  assert.equal(webSessionKey(0), "web:0");
  assert.equal(webSessionKey(Number.NaN), "web:0");
  assert.equal(appSessionKey(1767225600), "app:1767225600");
  // 2 trình duyệt đăng nhập khác lúc → 2 khoá khác nhau → 2 phiên.
  assert.notEqual(webSessionKey(1767225600123), webSessionKey(1767225600124));
  // Khoá vừa cột login_session.session_key (VarChar 40).
  assert.ok(webSessionKey(Number.MAX_SAFE_INTEGER).length <= 40);
  assert.ok(appSessionKey(Number.MAX_SAFE_INTEGER).length <= 40);
});

test("lúc đăng nhập lưu lại: web = loginAt, thiếu → null; app = lúc cấp token", () => {
  assert.equal(sessionLoginAt(LOGIN_SESSION_KIND.web, 1767225600123)?.getTime(), 1767225600123);
  assert.equal(sessionLoginAt(LOGIN_SESSION_KIND.web, undefined), null);
  assert.equal(sessionLoginAt(LOGIN_SESSION_KIND.app, 1767225600)?.getTime(), 1767225600000);
  assert.equal(sessionLoginAt(LOGIN_SESSION_KIND.app, 0), null);
});

test("lần hoạt động gần nhất: ghi tối đa 5 phút / lần", () => {
  assert.equal(LAST_SEEN_THROTTLE_MS, 5 * MIN);
  assert.equal(shouldTouchLastSeen(new Date(NOW - 4 * MIN), NOW), false);
  assert.equal(shouldTouchLastSeen(new Date(NOW - 5 * MIN), NOW), true);
});

test("User-Agent: cắt còn 300 ký tự, rỗng → null", () => {
  assert.equal(clampUserAgent("  "), null);
  assert.equal(clampUserAgent(null), null);
  assert.equal(clampUserAgent("x".repeat(500))?.length, USER_AGENT_MAX);
});

test("phiên còn mở: chưa bị đăng xuất, chưa hết 30 ngày, tài khoản không khoá, chưa bị cắt vì đặt lại mật khẩu", () => {
  const r = row({ id: "s1", userId: "u1" });
  assert.equal(isLoginSessionOpen(r, active, NOW), true);
  assert.equal(isLoginSessionOpen({ ...r, revokedAt: new Date(NOW - MIN) }, active, NOW), false);
  assert.equal(isLoginSessionOpen(r, { ...active, accountStatus: "LOCKED" }, NOW), false);
  assert.equal(isLoginSessionOpen(r, null, NOW), false);
  // Đặt lại mật khẩu SAU lúc đăng nhập → cắt; TRƯỚC → không.
  assert.equal(isLoginSessionOpen(r, { ...active, passwordResetAt: new Date(NOW - DAY) }, NOW), false);
  assert.equal(isLoginSessionOpen(r, { ...active, passwordResetAt: new Date(NOW - 3 * DAY) }, NOW), true);
  // Phiên rất cũ (không mốc đăng nhập): tài khoản từng được đặt lại → đã bị cắt (như require-auth).
  assert.equal(isLoginSessionOpen({ ...r, loginAt: null }, { ...active, passwordResetAt: new Date(NOW - 90 * DAY) }, NOW), false);
  assert.equal(isLoginSessionOpen({ ...r, loginAt: null }, active, NOW), true);
  // Web: 30 ngày kể từ lần hoạt động cuối (phiên tự gia hạn khi dùng).
  assert.equal(isLoginSessionOpen({ ...r, loginAt: new Date(NOW - 60 * DAY), lastSeenAt: new Date(NOW - DAY) }, active, NOW), true);
  assert.equal(isLoginSessionOpen({ ...r, lastSeenAt: new Date(NOW - LOGIN_SESSION_TTL_MS) }, active, NOW), false);
  // App: 30 ngày kể từ lúc cấp token (không gia hạn).
  const app = { ...r, kind: LOGIN_SESSION_KIND.app, loginAt: new Date(NOW - 31 * DAY), lastSeenAt: new Date(NOW - MIN) };
  assert.equal(isLoginSessionOpen(app, active, NOW), false);
  assert.equal(isLoginSessionOpen({ ...app, loginAt: new Date(NOW - 29 * DAY) }, active, NOW), true);
});

test("token app cấp cùng giây với lúc đặt lại mật khẩu: khớp luật cắt phiên của require-auth (mốc cuối giây)", () => {
  // require-auth dùng mobileLoginAtMs (cuối giây); dòng phiên lưu đầu giây → chỉ lệch trong cùng 1 giây, không ảnh hưởng việc chặn.
  const issuedAt = Math.floor(NOW / 1000);
  assert.ok(mobileLoginAtMs(issuedAt) - (sessionLoginAt(LOGIN_SESSION_KIND.app, issuedAt)?.getTime() ?? 0) < 1000);
});

test("AC1 / AC2: nhóm phiên mở theo người, hoạt động gần nhất trước; người không có phiên mở không nằm trong danh sách", () => {
  const rows = [
    row({ id: "a1", userId: "u1", lastSeenAt: new Date(NOW - 30 * MIN), userAgent: SAFARI_IPHONE, loginAt: new Date(NOW - 3 * DAY) }),
    row({ id: "a2", userId: "u1", lastSeenAt: new Date(NOW - 2 * MIN), userAgent: CHROME_WIN, loginAt: new Date(NOW - DAY) }),
    row({ id: "b1", userId: "u2", revokedAt: new Date(NOW - MIN) }),
    row({ id: "c1", userId: "u3" }),
  ];
  const owners = new Map<string, SessionOwner>([
    ["u1", active],
    ["u2", active],
    ["u3", { ...active, accountStatus: "LOCKED" }],
  ]);
  const map = groupOpenSessions(rows, owners, NOW, "a2");
  assert.deepEqual(Object.keys(map), ["u1"]);
  assert.deepEqual(
    map.u1.map((s) => [s.id, s.device, s.current]),
    [
      ["a2", "Chrome · Windows", true],
      ["a1", "Safari · iOS", false],
    ],
  );
  assert.equal(map.u1[0].loginAt, new Date(NOW - DAY).toISOString());
  assert.equal(map.u1[0].lastSeenAt, new Date(NOW - 2 * MIN).toISOString());
});

test("dữ liệu trả ra màn hình chỉ có mã dòng, thiết bị, giờ, cờ phiên đang dùng — không khoá phiên, không User-Agent thô", () => {
  const map = groupOpenSessions([row({ id: "a1", userId: "u1" })], new Map([["u1", active]]), NOW, null);
  assert.deepEqual(Object.keys(map.u1[0]).sort(), ["app", "current", "device", "id", "lastSeenAt", "loginAt"]);
});

test("bộ lọc Tất cả / Có phiên mở / Không có phiên; đăng xuất xong dòng biến mất, hết phiên → bỏ khỏi danh sách", () => {
  const map = groupOpenSessions(
    [row({ id: "a1", userId: "u1" }), row({ id: "a2", userId: "u1", lastSeenAt: new Date(NOW - MIN) })],
    new Map([["u1", active]]),
    NOW,
    null,
  );
  assert.equal(matchesLoginSessionFilter(map.u1, "open"), true);
  assert.equal(matchesLoginSessionFilter(map.u1, "none"), false);
  assert.equal(matchesLoginSessionFilter(undefined, "none"), true);
  assert.equal(matchesLoginSessionFilter(undefined, "all"), true);
  const one = withoutLoginSession(map, "u1", "a2");
  assert.deepEqual(one.u1.map((s) => s.id), ["a1"]);
  assert.deepEqual(withoutLoginSession(one, "u1", "a1"), {});
  assert.equal(map.u1.length, 2, "không sửa bản cũ");
});

test("thiết bị: đọc trình duyệt + hệ điều hành; trình duyệt gói Chrome nhận đúng; app → App Ogs OS; không nhận ra → null; không đoán AI", () => {
  assert.equal(deviceLabel("WEB", CHROME_WIN), "Chrome · Windows");
  assert.equal(deviceLabel("WEB", EDGE_WIN), "Edge · Windows");
  assert.equal(deviceLabel("WEB", COCCOC_MAC), "Cốc Cốc · macOS");
  assert.equal(deviceLabel("WEB", SAFARI_IPHONE), "Safari · iOS");
  assert.equal(deviceLabel("WEB", FIREFOX_LINUX), "Firefox · Linux");
  assert.equal(deviceLabel("WEB", null), null);
  assert.equal(deviceLabel("WEB", "curl/8.5.0"), null);
  assert.equal(deviceLabel("APP", OKHTTP), APP_DEVICE_LABEL);
  assert.equal(deviceLabel("APP", "Dart/3.5 (dart:io) Android"), `${APP_DEVICE_LABEL} · Android`);
  assert.equal(deviceLabel("APP", null), APP_DEVICE_LABEL);
  for (const ua of [CHROME_WIN, SAFARI_IPHONE, "ChatGPT-User/1.0", "Claude-User"]) {
    assert.ok(!/\bAI\b/.test(deviceLabel("WEB", ua) ?? ""), ua);
  }
});

test("mã dòng phiên: cuid2 thường, không nhận chuỗi lạ", () => {
  assert.ok(LOGIN_SESSION_ID_PATTERN.test("cm1abcdefghijklmnopqrstu"));
  assert.ok(!LOGIN_SESSION_ID_PATTERN.test("abc"));
  assert.ok(!LOGIN_SESSION_ID_PATTERN.test("web:1767225600123"));
});

test("nhật ký CEO đăng xuất phiên: ghi thiết bị + lúc đăng nhập (ai làm / của ai / lúc nào ở cột của dòng) — không mã phiên, không bị lọc", () => {
  assert.ok(isKnownAuditAction(AUDIT_ACTIONS.loginSessionRevoke));
  const after = revokeAuditAfter({ device: "Chrome · Windows", loginAt: "2027-01-01T08:00:00.000Z" });
  assert.deepEqual(sanitizeAuditValue(after), after);
  assert.deepEqual(Object.keys(after).sort(), ["device", "loginAt"]);
  assert.equal(revokeAuditAfter({ device: null, loginAt: null }).device, UNKNOWN_DEVICE_CODE);
});

test("dòng phiên (đăng xuất phiên + từ chối của 2 action phiên) bị lọc cho người không phải CEO; dòng khác giữ", () => {
  assert.equal(isLoginSessionAuditRow({ action: AUDIT_ACTIONS.loginSessionRevoke, after: {} }), true);
  assert.equal(isLoginSessionAuditRow({ action: AUDIT_ACTIONS.accessDenied, after: { attempted: LOGIN_SESSION_AUDIT_ATTEMPT.list } }), true);
  assert.equal(isLoginSessionAuditRow({ action: AUDIT_ACTIONS.accessDenied, after: { attempted: LOGIN_SESSION_AUDIT_ATTEMPT.revoke } }), true);
  assert.equal(isLoginSessionAuditRow({ action: AUDIT_ACTIONS.accessDenied, after: { attempted: "users.edit" } }), false);
  assert.equal(isLoginSessionAuditRow({ action: AUDIT_ACTIONS.userLock, after: {} }), false);
  const where = JSON.stringify(loginSessionAuditHiddenWhere());
  assert.ok(where.includes(AUDIT_ACTIONS.loginSessionRevoke));
  assert.ok(where.includes("login_session."));
});

test("nối dây: 2 action CEO kiểm quyền ở máy chủ (dùng lại luật CEO của Kết nối AI) + ghi access.denied; require-auth chặn phiên đã đăng xuất", () => {
  const root = process.cwd();
  const read = (p: string) => readFileSync(join(root, p), "utf8");
  const actions = read("src/actions/login-sessions.ts");
  for (const name of ["listUserLoginSessions", "revokeUserLoginSession"]) {
    const body = actions.slice(actions.indexOf(`export async function ${name}`));
    const head = body.slice(0, body.indexOf("\n}\n"));
    assert.match(head, /requireLoginSessionManager\(session, LOGIN_SESSION_AUDIT_ATTEMPT\.(list|revoke)/, name);
  }
  const admin = read("src/lib/users/login-session-admin.ts");
  assert.match(admin, /return canManageAiConnections\(userId\)/);
  assert.match(admin, /writeDeniedAudit\(/);
  const history = read("src/actions/audit-history.ts");
  assert.equal((history.match(/hideLoginSessions = !\(await canManageLoginSessions\(session\.user\.id\)\)/g) ?? []).length, 2);
  const auth = read("src/lib/require-auth.ts");
  assert.match(auth, /if \(loginSession\?\.revoked\) return \{ status: "anonymous" \} as const;/);
  // File require-auth nhập không được kéo ngược về require-auth (vòng nhập).
  assert.ok(!read("src/lib/users/login-session-server.ts").includes("@/lib/require-auth"));
  assert.ok(!read("src/lib/users/login-session-server.ts").includes("ai-connections-server"));
});
