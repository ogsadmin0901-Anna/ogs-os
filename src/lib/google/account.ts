import "server-only";
import { db } from "@/lib/db";
import { googleConfig } from "./config";
import { GoogleGrantError, refreshAccessToken, revokeToken, type TokenSet } from "./oauth";
import { decryptToken, encryptToken } from "./secrets";

// Tài khoản Google đã kết nối của 1 người (bảng google_account). Token chỉ giải mã ở server, trong hàm này.

/** Người này chưa kết nối Google (hoặc quyền đã bị thu hồi → đã xoá kết nối) → không đồng bộ được bằng tài khoản của họ. */
export class GoogleNotConnectedError extends Error {}

/** Còn ≥ 60s mới hết hạn thì dùng lại access token đã lưu. */
const EXPIRY_MARGIN_MS = 60_000;

export async function googleAccountEmail(userId: string): Promise<string | null> {
  const row = await db.googleAccount.findUnique({ where: { userId }, select: { email: true } });
  return row?.email ?? null;
}

export async function saveGoogleAccount(userId: string, email: string, tokens: TokenSet): Promise<void> {
  const existing = await db.googleAccount.findUnique({ where: { userId }, select: { refreshToken: true, email: true } });
  // Google chỉ trả refresh token khi người dùng đồng ý (prompt=consent luôn bật) — thiếu thì giữ cái cũ, nhưng CHỈ khi vẫn
  // là tài khoản đó (đổi tài khoản mà giữ token cũ → hiện tài khoản mới nhưng tạo sự kiện bằng tài khoản cũ).
  const reusable = existing && existing.email === email ? existing.refreshToken : undefined;
  const refreshToken = tokens.refreshToken ? encryptToken(tokens.refreshToken) : reusable;
  if (!refreshToken) throw new Error("Google không trả refresh token");
  const data = {
    email,
    refreshToken,
    accessToken: encryptToken(tokens.accessToken),
    accessExpiresAt: tokens.expiresAt,
  };
  await db.googleAccount.upsert({ where: { userId }, create: { userId, ...data }, update: data });
}

/** Access token hợp lệ của người này (tự làm mới bằng refresh token). Quyền bị thu hồi → xoá kết nối + GoogleNotConnectedError. */
export async function googleAccessToken(userId: string): Promise<string> {
  const config = googleConfig();
  if (!config) throw new GoogleNotConnectedError("Chưa cấu hình Google");
  const row = await db.googleAccount.findUnique({ where: { userId } });
  if (!row) throw new GoogleNotConnectedError("Chưa kết nối Google");
  const cached = row.accessToken ? decryptToken(row.accessToken) : null;
  if (cached && row.accessExpiresAt && row.accessExpiresAt.getTime() - Date.now() > EXPIRY_MARGIN_MS) return cached;

  const refreshToken = decryptToken(row.refreshToken);
  if (!refreshToken) {
    await db.googleAccount.deleteMany({ where: { userId } });
    throw new GoogleNotConnectedError("Kết nối Google không còn đọc được (đổi AUTH_SECRET?)");
  }
  try {
    const tokens = await refreshAccessToken(config, refreshToken);
    await db.googleAccount.update({
      where: { userId },
      data: { accessToken: encryptToken(tokens.accessToken), accessExpiresAt: tokens.expiresAt },
    });
    return tokens.accessToken;
  } catch (err) {
    if (err instanceof GoogleGrantError) {
      await db.googleAccount.deleteMany({ where: { userId } });
      throw new GoogleNotConnectedError("Google đã thu hồi quyền — kết nối lại");
    }
    throw err;
  }
}

/** Ngắt kết nối: xoá ở QMS rồi gỡ quyền phía Google (sự kiện / link Meet đã tạo vẫn còn, chỉ ngừng đồng bộ). */
export async function disconnectGoogleAccount(userId: string): Promise<void> {
  const row = await db.googleAccount.findUnique({ where: { userId }, select: { refreshToken: true } });
  if (!row) return;
  await db.googleAccount.deleteMany({ where: { userId } });
  const token = decryptToken(row.refreshToken);
  if (token) await revokeToken(token);
}
