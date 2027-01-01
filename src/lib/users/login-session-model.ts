import { AUDIT_ACTIONS } from "@/lib/audit/audit-model";
import { isSessionRevoked } from "@/lib/users/password-reset-model";

// OGS-436: phiên đăng nhập web / Ogs OS App — CEO thấy ai đang có phiên mở, đăng xuất từng phiên (/hr/accounts → Người dùng).
// THUẦN — test: login-session-model.test.ts. Không nhập gì của máy chủ (dùng được cả ở giao diện).
// Ghi / đọc DB: src/lib/users/login-session-server.ts; kiểm ở mọi lượt gọi: src/lib/require-auth.ts; action CEO: src/actions/login-sessions.ts.
//
// Nhận ra phiên KHÔNG cần lưu token: token web (JWT NextAuth) có sẵn mốc đăng nhập loginAt (ms, OGS-236); token app có lúc cấp (giây).
// Khoá phiên = người + mốc đó. Phiên rất cũ (token web trước OGS-236 không có loginAt) → chung 1 khoá "web:0" = 1 dòng.
// Dữ liệu trả ra màn hình CHỈ có: mã dòng (để bấm Đăng xuất), thiết bị, lúc đăng nhập, lần hoạt động gần nhất, cờ "phiên bạn đang dùng".

export const LOGIN_SESSION_KIND = { web: "WEB", app: "APP" } as const;
export type LoginSessionKind = (typeof LOGIN_SESSION_KIND)[keyof typeof LOGIN_SESSION_KIND];

/** Hạn phiên — bằng session.maxAge (auth.config.ts) và MOBILE_TOKEN_TTL_SECONDS (token app). */
export const LOGIN_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** "Lần hoạt động gần nhất" ghi tối đa 1 lần / 5 phút mỗi phiên (PO chọn — không ghi DB ở mọi lượt bấm). */
export const LAST_SEEN_THROTTLE_MS = 5 * 60 * 1000;
/** Độ dài tối đa User-Agent lưu lại (cột login_session.user_agent). */
export const USER_AGENT_MAX = 300;

/** Câu báo (máy chủ ném / màn hình so) — bản dịch: messages serverErrors (i18n/server-error-sources.ts). */
export const LOGIN_SESSION_MSG = {
  ceoOnly: "Chỉ CEO xem và đăng xuất được phiên đăng nhập của người khác",
  notActive: "Phiên này đã kết thúc",
  invalid: "Phiên đăng nhập không hợp lệ",
  ownCurrent: "Đây là phiên bạn đang dùng — dùng nút Đăng xuất của tài khoản",
} as const;

/** "Định làm" ghi ở dòng access.denied của 2 action CEO. Tiền tố chung để lọc dòng phiên khỏi người không phải CEO. */
export const LOGIN_SESSION_AUDIT_ATTEMPT = { list: "login_session.list", revoke: AUDIT_ACTIONS.loginSessionRevoke } as const;
export const LOGIN_SESSION_AUDIT_PREFIX = "login_session.";

/** Mã dòng login_session (cuid2). */
export const LOGIN_SESSION_ID_PATTERN = /^[a-z0-9]{10,30}$/;

// ---------- Khoá phiên ----------

/** Khoá phiên web từ loginAt (ms) trong token. Không có / sai → "web:0" (phiên rất cũ — gộp chung). */
export function webSessionKey(loginAtMs: number | null | undefined): string {
  return `web:${validMs(loginAtMs) ?? 0}`;
}

/** Khoá phiên app từ lúc cấp token (giây). */
export function appSessionKey(issuedAtSeconds: number): string {
  return `app:${Math.max(0, Math.floor(issuedAtSeconds))}`;
}

function validMs(ms: number | null | undefined): number | null {
  return typeof ms === "number" && Number.isFinite(ms) && ms > 0 ? Math.floor(ms) : null;
}

/** Lúc đăng nhập lưu vào dòng phiên: web = loginAt (ms), không có → null; app = lúc cấp token (giây). */
export function sessionLoginAt(kind: LoginSessionKind, stamp: number | null | undefined): Date | null {
  if (kind === LOGIN_SESSION_KIND.app) return typeof stamp === "number" && Number.isFinite(stamp) && stamp > 0 ? new Date(stamp * 1000) : null;
  const ms = validMs(stamp);
  return ms === null ? null : new Date(ms);
}

/** Đến lúc ghi lại "lần hoạt động gần nhất" chưa (tối đa 5 phút / lần). */
export function shouldTouchLastSeen(lastSeenAt: Date, now: number): boolean {
  return now - lastSeenAt.getTime() >= LAST_SEEN_THROTTLE_MS;
}

/** User-Agent cắt gọn để lưu (rỗng → null). */
export function clampUserAgent(ua: string | null | undefined): string | null {
  const v = ua?.trim();
  return v ? v.slice(0, USER_AGENT_MAX) : null;
}

// ---------- Phiên còn mở ----------

export interface LoginSessionRow {
  id: string;
  userId: string;
  kind: string;
  userAgent: string | null;
  loginAt: Date | null;
  lastSeenAt: Date;
  revokedAt: Date | null;
}

export interface SessionOwner {
  accountStatus: string;
  passwordResetAt: Date | null;
}

/**
 * Phiên còn vào được OS: chưa bị kết thúc, chưa hết hạn (web: 30 ngày kể từ lần hoạt động cuối — phiên NextAuth tự gia hạn khi dùng;
 * app: 30 ngày kể từ lúc cấp token), tài khoản không bị khoá, chưa bị cắt vì Admin / CEO đặt lại mật khẩu sau lúc đăng nhập (OGS-236).
 */
export function isLoginSessionOpen(row: LoginSessionRow, owner: SessionOwner | null | undefined, now: number): boolean {
  if (row.revokedAt || !owner || owner.accountStatus === "LOCKED") return false;
  const base = row.kind === LOGIN_SESSION_KIND.app ? (row.loginAt ?? row.lastSeenAt) : row.lastSeenAt;
  if (base.getTime() + LOGIN_SESSION_TTL_MS <= now) return false;
  return !isSessionRevoked(row.loginAt?.getTime() ?? 0, owner.passwordResetAt);
}

/** Điều kiện đọc sơ bộ (Prisma where của login_session) — chưa kết thúc, hoạt động trong 30 ngày. Lọc kỹ bằng isLoginSessionOpen. */
export function openSessionCandidateWhere(now: number) {
  return { revokedAt: null, lastSeenAt: { gt: new Date(now - LOGIN_SESSION_TTL_MS) } };
}

export interface LoginSessionView {
  /** Mã dòng — chỉ để gửi lại khi bấm Đăng xuất, không hiện. */
  id: string;
  app: boolean;
  /** Thiết bị / trình duyệt đọc từ User-Agent ("Chrome · Windows", "App Ogs OS · Android"); null = không nhận ra. */
  device: string | null;
  /** ISO; null = phiên rất cũ (token không có mốc đăng nhập). */
  loginAt: string | null;
  /** ISO. */
  lastSeenAt: string;
  /** Phiên người xem đang dùng — không có nút Đăng xuất. */
  current: boolean;
}

/** userId → phiên còn mở (hoạt động gần nhất trước). Người không có trong map = không có phiên mở. */
export type LoginSessionsByUser = Record<string, LoginSessionView[]>;

export function toLoginSessionView(row: LoginSessionRow, currentSessionId: string | null): LoginSessionView {
  const app = row.kind === LOGIN_SESSION_KIND.app;
  return {
    id: row.id,
    app,
    device: deviceLabel(row.kind, row.userAgent),
    loginAt: row.loginAt?.toISOString() ?? null,
    lastSeenAt: row.lastSeenAt.toISOString(),
    current: row.id === currentSessionId,
  };
}

/** Các dòng đọc sơ bộ → phiên còn mở, nhóm theo người, hoạt động gần nhất trước. */
export function groupOpenSessions(
  rows: readonly LoginSessionRow[],
  owners: ReadonlyMap<string, SessionOwner>,
  now: number,
  currentSessionId: string | null,
): LoginSessionsByUser {
  const out: LoginSessionsByUser = {};
  const sorted = [...rows].sort((a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime());
  for (const row of sorted) {
    if (!isLoginSessionOpen(row, owners.get(row.userId), now)) continue;
    (out[row.userId] ??= []).push(toLoginSessionView(row, currentSessionId));
  }
  return out;
}

export const LOGIN_SESSION_FILTERS = ["all", "open", "none"] as const;
export type LoginSessionFilter = (typeof LOGIN_SESSION_FILTERS)[number];

/** Bộ lọc Tất cả / Có phiên mở / Không có phiên. */
export function matchesLoginSessionFilter(sessions: readonly LoginSessionView[] | undefined, filter: LoginSessionFilter): boolean {
  const open = (sessions?.length ?? 0) > 0;
  if (filter === "open") return open;
  if (filter === "none") return !open;
  return true;
}

/** Bỏ 1 phiên khỏi danh sách (vừa đăng xuất xong) — người hết phiên thì bỏ khỏi map. */
export function withoutLoginSession(map: LoginSessionsByUser, userId: string, sessionId: string): LoginSessionsByUser {
  const rest = (map[userId] ?? []).filter((s) => s.id !== sessionId);
  const next = { ...map };
  if (rest.length) next[userId] = rest;
  else delete next[userId];
  return next;
}

// ---------- Thiết bị ----------

/** Tên app hiện cho phiên Ogs OS App (PO chốt). */
export const APP_DEVICE_LABEL = "App Ogs OS";

// Thứ tự quan trọng: trình duyệt "gói" Chrome (Edge, Cốc Cốc, Opera…) phải xét trước Chrome; Chrome trước Safari.
const BROWSERS: readonly [RegExp, string][] = [
  [/HeadlessChrome/i, "Headless Chrome"],
  [/Edg(e|A|iOS)?\//, "Edge"],
  [/coc_coc_browser|CocCoc/i, "Cốc Cốc"],
  [/OPR\/|Opera/, "Opera"],
  [/SamsungBrowser/, "Samsung Internet"],
  [/Zalo/i, "Zalo"],
  [/FBAN|FBAV|FB_IAB/, "Facebook"],
  [/Firefox\/|FxiOS/, "Firefox"],
  [/Chrome\/|CriOS/, "Chrome"],
  [/Safari\//, "Safari"],
];

const SYSTEMS: readonly [RegExp, string][] = [
  [/iPhone|iPad|iPod/, "iOS"],
  [/Android/, "Android"],
  [/Windows/, "Windows"],
  [/Mac OS X|Macintosh/, "macOS"],
  [/CrOS/, "ChromeOS"],
  [/Linux/, "Linux"],
];

const firstMatch = (ua: string, list: readonly [RegExp, string][]): string | null => list.find(([re]) => re.test(ua))?.[1] ?? null;

/**
 * Thiết bị / trình duyệt đọc từ User-Agent — chỉ đúng tương đối (trình duyệt tự khai, giả được). App → "App Ogs OS" (+ hệ điều hành
 * nếu đọc được). Web không nhận ra gì → null (màn hình hiện "Không rõ thiết bị"). KHÔNG đoán "đây là AI".
 */
export function deviceLabel(kind: string, userAgent: string | null | undefined): string | null {
  const ua = userAgent ?? "";
  const os = ua ? firstMatch(ua, SYSTEMS) : null;
  if (kind === LOGIN_SESSION_KIND.app) return os ? `${APP_DEVICE_LABEL} · ${os}` : APP_DEVICE_LABEL;
  if (!ua) return null;
  const browser = firstMatch(ua, BROWSERS);
  if (browser && os) return `${browser} · ${os}`;
  return browser ?? os;
}

// ---------- Nhật ký: dòng phiên chỉ CEO thấy ----------

const asRecord = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** Dòng nhật ký nói về phiên đăng nhập: CEO đăng xuất phiên, hoặc bị từ chối khi gọi action xem / đăng xuất phiên. */
export function isLoginSessionAuditRow(row: { action: string; after: unknown }): boolean {
  if (row.action === AUDIT_ACTIONS.loginSessionRevoke) return true;
  if (row.action !== AUDIT_ACTIONS.accessDenied) return false;
  const attempted = asRecord(row.after)?.attempted;
  return typeof attempted === "string" && attempted.startsWith(LOGIN_SESSION_AUDIT_PREFIX);
}

/** Điều kiện truy vấn (Prisma where của audit_log) bỏ dòng phiên đăng nhập — cho người xem không phải CEO. */
export function loginSessionAuditHiddenWhere() {
  return {
    AND: [
      { action: { not: AUDIT_ACTIONS.loginSessionRevoke } },
      { NOT: { action: AUDIT_ACTIONS.accessDenied, after: { path: ["attempted"], string_starts_with: LOGIN_SESSION_AUDIT_PREFIX } } },
    ],
  };
}

/** Mã ghi ở trường "device" của nhật ký khi không nhận ra thiết bị (màn hình dịch thành "Không rõ thiết bị"). */
export const UNKNOWN_DEVICE_CODE = "unknown";

/** Giá trị "sau" của dòng nhật ký CEO đăng xuất phiên: thiết bị + lúc đăng nhập — không mã phiên, không token. */
export function revokeAuditAfter(view: Pick<LoginSessionView, "device" | "loginAt">): { device: string; loginAt: string | null } {
  return { device: view.device ?? UNKNOWN_DEVICE_CODE, loginAt: view.loginAt };
}
