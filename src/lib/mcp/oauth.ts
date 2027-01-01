import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { createNotification } from "@/lib/notify";
import { connectorAppOf, type ConnectorApp } from "@/lib/mcp/connector-app-model";
import {
  ACCESS_TOKEN_TTL_MS,
  AUTH_CODE_TTL_MS,
  MCP_SCOPE,
  REFRESH_TOKEN_TTL_MS,
  clientLabel,
  hashSecret,
  isAllowedRedirectUri,
  newAccessToken,
  newAuthCode,
  newClientId,
  newRefreshToken,
  originsOf,
  redirectUrisFromEnv,
  verifyPkce,
  type OAuthErrorCode,
  type RegisterInput,
  type TokenRequest,
} from "@/lib/mcp/oauth-model";

// Lưu trữ OAuth của connector MCP (bảng mcp_client / mcp_grant / mcp_auth_code / mcp_token — SQL 2026-11-20a). Chỉ lưu SHA-256 của
// mã / token. Logic thuần + kiểm tham số: oauth-model.ts.

const DAY_MS = 86_400_000;
/** 1 lần Cho phép dùng được tối đa bấy lâu (gia hạn token không kéo dài mãi) — hết thì người dùng bấm Kết nối lại. */
export const GRANT_MAX_AGE_MS = 90 * DAY_MS;
/** Trần số ứng dụng đăng ký — chỉ chạm tới khi thử trên máy dev (localhost đủ kiểu); đầy thì bỏ ứng dụng cũ nhất chưa ai kết nối. */
const CLIENTS_MAX = 500;

/** Địa chỉ công khai của OS (issuer, resource) — NEXTAUTH_URL (https://os… / https://os-dev…). */
export function publicOrigin(): string {
  const raw = process.env.MCP_PUBLIC_URL ?? process.env.NEXTAUTH_URL ?? "http://localhost:3000";
  return raw.replace(/\/+$/, "");
}

export const allowedRedirectUris = (): string[] => redirectUrisFromEnv(process.env.MCP_REDIRECT_URIS);
/** Thử trên máy dev bằng MCP Inspector (http://localhost) — bản build production (os / os-dev) KHÔNG bao giờ bật được. */
export const allowLocalhostRedirect = (): boolean => process.env.MCP_ALLOW_LOCALHOST === "1" && process.env.NODE_ENV !== "production";
/** Địa chỉ quay về còn được phép theo cấu hình hiện tại (kiểm lại ở mỗi lần Cho phép, không chỉ lúc đăng ký). */
export const isRedirectAllowedNow = (uri: string): boolean => isAllowedRedirectUri(uri, allowedRedirectUris(), allowLocalhostRedirect());
/** Origin trình duyệt được gọi /api/mcp (ngoài chính OS). */
export const allowedBrowserOrigins = (): string[] => originsOf(allowedRedirectUris());

export class OAuthError extends Error {
  constructor(
    public code: OAuthErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "OAuthError";
  }
}

/** Dọn mã đăng nhập hết hạn (lỗi dọn không chặn việc chính). */
async function purgeExpiredCodes(): Promise<void> {
  await db.mcpAuthCode.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - DAY_MS) } } });
}

/**
 * Đăng ký ứng dụng. Cùng bộ địa chỉ quay về → DÙNG LẠI ứng dụng đã có (client công khai: client_id không phải bí mật, tên tự khai không
 * dùng để hiện): chỉ nhận đúng địa chỉ của Claude nên trên os / os-dev bảng chỉ có vài dòng — ai đăng ký bao nhiêu lần cũng không làm
 * đầy bảng hay chặn người khác kết nối. Không xoá ứng dụng cũ theo tuổi (Claude giữ client_id đã cấp để dùng lâu dài).
 */
export async function registerClient(input: RegisterInput) {
  await purgeExpiredCodes().catch((err: unknown) => console.error("[oauth] không dọn được mã cũ", err));
  const redirectUris = [...input.redirectUris].sort();
  const existing = await db.mcpClient.findFirst({ where: { redirectUris: { equals: redirectUris } }, orderBy: { createdAt: "asc" } });
  if (existing) return existing;
  if ((await db.mcpClient.count()) >= CLIENTS_MAX) {
    const oldestUnused = await db.mcpClient.findFirst({ where: { grants: { none: {} } }, orderBy: { createdAt: "asc" }, select: { id: true } });
    if (!oldestUnused) throw new OAuthError("temporarily_unavailable", "Tạm thời không nhận đăng ký ứng dụng mới");
    await db.mcpClient.delete({ where: { id: oldestUnused.id } });
  }
  return db.mcpClient.create({ data: { id: newClientId(), name: input.name, redirectUris } });
}

export function findClient(id: string) {
  if (!/^mcpc_[A-Za-z0-9_-]{10,40}$/.test(id)) return Promise.resolve(null);
  return db.mcpClient.findUnique({ where: { id }, select: { id: true, name: true, redirectUris: true } });
}

/** Người bấm "Cho phép" → mã 5 phút (dùng 1 lần). Trả mã thật (chỉ lần này). */
export async function createAuthCode(input: { clientId: string; userId: string; redirectUri: string; codeChallenge: string }): Promise<string> {
  const code = newAuthCode();
  await db.mcpAuthCode.create({
    data: { ...input, codeHash: hashSecret(code), expiresAt: new Date(Date.now() + AUTH_CODE_TTL_MS) },
  });
  return code;
}

export interface IssuedTokens {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
  scope: string;
}

async function issueTokens(grantId: string): Promise<IssuedTokens> {
  const access = newAccessToken();
  const refresh = newRefreshToken();
  const now = Date.now();
  // Dọn token đã hết hạn của kết nối này (token gia hạn đã dùng giữ tới hết hạn để còn phát hiện dùng lại).
  await db.mcpToken.deleteMany({ where: { grantId, expiresAt: { lt: new Date(now) } } });
  await db.mcpToken.createMany({
    data: [
      { tokenHash: hashSecret(access), kind: "access", grantId, expiresAt: new Date(now + ACCESS_TOKEN_TTL_MS) },
      { tokenHash: hashSecret(refresh), kind: "refresh", grantId, expiresAt: new Date(now + REFRESH_TOKEN_TTL_MS) },
    ],
  });
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TOKEN_TTL_MS / 1000, refresh_token: refresh, scope: MCP_SCOPE };
}

const invalidGrant = (msg = "Mã / token không hợp lệ hoặc đã hết hạn") => new OAuthError("invalid_grant", msg);

/** Báo cho chính người dùng mỗi lần có kết nối mới — lỡ bị dụ bấm Cho phép thì thấy ngay và ngắt được. */
async function notifyNewGrant(userId: string, redirectUri: string, clientName: string): Promise<void> {
  const { label } = clientLabel(redirectUri, clientName);
  await createNotification({
    userId,
    type: "mcp_connected",
    title: "Ứng dụng mới được kết nối",
    message: `${label} vừa được kết nối với tài khoản của bạn trên Ogs OS. Không phải bạn? Ngắt ngay ở Hồ sơ cá nhân → Ứng dụng đã kết nối.`,
    link: "/profile#ung-dung-da-ket-noi",
  });
}

async function exchangeCode(req: Extract<TokenRequest, { grant: "authorization_code" }>): Promise<IssuedTokens> {
  const granted = await db.$transaction(async (tx) => {
    const row = await tx.mcpAuthCode.findUnique({ where: { codeHash: hashSecret(req.code) }, include: { client: { select: { name: true } } } });
    if (!row || row.clientId !== req.clientId || row.redirectUri !== req.redirectUri) throw invalidGrant();
    // Nhận mã bằng updateMany có điều kiện: 2 request song song chỉ 1 thắng, mã đã đổi thành công không dùng lại được. Kiểm sau đó hỏng
    // (sai code_verifier…) → cả giao dịch hoàn lại, mã CHƯA bị dùng: người lạ thử sai không phá được lượt đăng nhập của người thật, mà
    // không có verifier thì vẫn không đổi được token.
    const claimed = await tx.mcpAuthCode.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
    if (claimed.count === 0 || row.expiresAt.getTime() < Date.now()) throw invalidGrant();
    if (!verifyPkce(req.codeVerifier, row.codeChallenge)) throw invalidGrant("code_verifier không khớp");
    const user = await tx.user.findUnique({ where: { id: row.userId }, select: { accountStatus: true } });
    if (!user || user.accountStatus === "LOCKED") throw invalidGrant("Tài khoản đã bị khoá");
    const grant = await tx.mcpGrant.create({ data: { clientId: row.clientId, userId: row.userId }, select: { id: true } });
    return { grantId: grant.id, userId: row.userId, redirectUri: row.redirectUri, clientName: row.client.name };
  });
  const tokens = await issueTokens(granted.grantId);
  await notifyNewGrant(granted.userId, granted.redirectUri, granted.clientName).catch((err: unknown) => console.error("[oauth] không gửi được thông báo kết nối mới", err));
  return tokens;
}

async function refreshTokens(req: Extract<TokenRequest, { grant: "refresh_token" }>): Promise<IssuedTokens> {
  const row = await db.mcpToken.findUnique({
    where: { tokenHash: hashSecret(req.refreshToken) },
    select: {
      id: true,
      kind: true,
      usedAt: true,
      expiresAt: true,
      grant: { select: { id: true, clientId: true, revokedAt: true, createdAt: true, user: { select: { accountStatus: true } } } },
    },
  });
  if (!row || row.kind !== "refresh" || row.grant.clientId !== req.clientId || row.grant.revokedAt) throw invalidGrant();
  if (row.usedAt) {
    // Token gia hạn bị dùng lại = có thể đã lộ → ngắt cả kết nối (OAuth 2.1 §4.3.1).
    await revokeGrantById(row.grant.id);
    throw invalidGrant();
  }
  if (row.expiresAt.getTime() < Date.now() || row.grant.user.accountStatus === "LOCKED") throw invalidGrant();
  if (Date.now() - row.grant.createdAt.getTime() > GRANT_MAX_AGE_MS) {
    await revokeGrantById(row.grant.id);
    throw invalidGrant("Kết nối đã quá hạn — bấm Kết nối lại");
  }
  const claimed = await db.mcpToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
  if (claimed.count === 0) throw invalidGrant();
  return issueTokens(row.grant.id);
}

export function exchangeToken(req: TokenRequest): Promise<IssuedTokens> {
  return req.grant === "authorization_code" ? exchangeCode(req) : refreshTokens(req);
}

const TOUCH_EVERY_MS = 5 * 60_000;

/**
 * Token truy cập → userId (kết nối chưa ngắt, token chưa hết hạn, người chưa khoá — requireAuth đọc lại người lần nữa) + ứng dụng của kết
 * nối (OGS-348: Claude / ChatGPT / Kết nối AI — chỉ để ghi "Nguồn tạo", không dùng phân quyền).
 */
export async function verifyAccessToken(token: string): Promise<{ userId: string; grantId: string; app: ConnectorApp } | null> {
  if (!/^qmso_[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const row = await db.mcpToken.findUnique({
    where: { tokenHash: hashSecret(token) },
    select: {
      kind: true,
      expiresAt: true,
      grant: { select: { id: true, userId: true, revokedAt: true, lastUsedAt: true, client: { select: { name: true, redirectUris: true } } } },
    },
  });
  if (!row || row.kind !== "access" || row.expiresAt.getTime() < Date.now() || row.grant.revokedAt) return null;
  const last = row.grant.lastUsedAt?.getTime() ?? 0;
  if (Date.now() - last > TOUCH_EVERY_MS) {
    void db.mcpGrant.update({ where: { id: row.grant.id }, data: { lastUsedAt: new Date() } }).catch(() => {});
  }
  return { userId: row.grant.userId, grantId: row.grant.id, app: connectorAppOf(row.grant.client) };
}

type RevokeHook = (tx: Prisma.TransactionClient) => Promise<void>;

async function revokeGrantById(grantId: string, onRevoked?: RevokeHook) {
  await db.$transaction(async (tx) => {
    await tx.mcpGrant.update({ where: { id: grantId }, data: { revokedAt: new Date() } });
    await tx.mcpToken.deleteMany({ where: { grantId } });
    if (onRevoked) await onRevoked(tx);
  });
}

/**
 * ĐIỀU KIỆN CHUNG "kết nối đang nối" (OGS-435): chưa ngắt + còn token gia hạn chưa dùng, chưa hết hạn. Hồ sơ (listUserGrants) và màn CEO
 * (listActiveGrants) cùng dùng — kết nối đã ngắt / hết hạn không hiện, không tính.
 */
export function activeGrantWhere(now: Date = new Date()) {
  return {
    revokedAt: null,
    tokens: { some: { kind: "refresh", usedAt: null, expiresAt: { gt: now } } },
  } satisfies Prisma.McpGrantWhereInput;
}

/** Kết nối đang hoạt động của người dùng (trang Hồ sơ → Ứng dụng đã kết nối). */
export function listUserGrants(userId: string) {
  return db.mcpGrant.findMany({
    where: { userId, ...activeGrantWhere() },
    orderBy: { createdAt: "desc" },
    select: { id: true, createdAt: true, lastUsedAt: true, client: { select: { name: true, redirectUris: true } } },
  });
}

/**
 * Kết nối đang hoạt động của NHIỀU người 1 lượt (OGS-435 — màn Người dùng của CEO). Không truyền danh sách = mọi người. Chỉ đọc tên /
 * địa chỉ quay về của ứng dụng để suy ra tên AI — không đọc token, không trả client_id. Người gọi tự kiểm quyền CEO.
 */
export function listActiveGrants(userIds?: readonly string[]) {
  if (userIds && userIds.length === 0) return Promise.resolve([]);
  return db.mcpGrant.findMany({
    where: { ...(userIds ? { userId: { in: [...userIds] } } : {}), ...activeGrantWhere() },
    orderBy: { createdAt: "desc" },
    select: { id: true, userId: true, createdAt: true, lastUsedAt: true, client: { select: { name: true, redirectUris: true } } },
  });
}

/** 1 kết nối còn đang nối của 1 người (null = không có / đã ngắt / hết hạn / không phải của người đó). */
export function findActiveUserGrant(userId: string, grantId: string) {
  return db.mcpGrant.findFirst({
    where: { id: grantId, userId, ...activeGrantWhere() },
    select: { id: true, client: { select: { name: true, redirectUris: true } } },
  });
}

/**
 * Ngắt 1 kết nối của 1 người (Hồ sơ: chính mình; OGS-435: CEO ngắt của người khác). false = không có / không phải của họ / đã ngắt.
 * `onRevoked` chạy CÙNG transaction với việc ngắt (vd ghi nhật ký) — lỗi thì cả việc ngắt quay lui.
 */
export async function revokeUserGrant(userId: string, grantId: string, onRevoked?: RevokeHook): Promise<boolean> {
  const grant = await db.mcpGrant.findFirst({ where: { id: grantId, userId, revokedAt: null }, select: { id: true } });
  if (!grant) return false;
  await revokeGrantById(grant.id, onRevoked);
  return true;
}

/**
 * Đổi / đặt lại mật khẩu → ngắt MỌI kết nối của người đó, kể cả mã đăng nhập vừa cấp chưa kịp đổi token (phiên bị lộ đã lỡ cho phép 1
 * ứng dụng thì đổi mật khẩu là cắt được).
 */
export async function revokeAllUserGrants(userId: string): Promise<void> {
  await db.$transaction([
    db.mcpAuthCode.deleteMany({ where: { userId } }),
    db.mcpToken.deleteMany({ where: { grant: { userId } } }),
    db.mcpGrant.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }),
  ]);
}
