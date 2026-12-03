// Email trong id_token Google (THUẦN — test: secrets.test.ts). id_token nhận TRỰC TIẾP từ token endpoint của Google qua
// HTTPS nên không cần kiểm chữ ký (https://developers.google.com/identity/openid-connect/openid-connect#obtainuserinfo).
// null = không có email / email chưa xác minh / sai định dạng.
export function idTokenEmail(idToken: string | null): string | null {
  const payload = idToken?.split(".")[1];
  if (!payload) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { email?: unknown; email_verified?: unknown };
    if (typeof claims.email !== "string" || claims.email_verified === false) return null;
    return claims.email.toLowerCase();
  } catch {
    return null;
  }
}
