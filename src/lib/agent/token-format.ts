import { createHash, randomBytes } from "node:crypto";

// Định dạng token Bearer của bot AI. THUẦN (node:crypto) — có test. Token thật chỉ hiện 1 lần lúc cấp; DB chỉ giữ SHA-256.
// Cấp / thu hồi token: màn hình Users → Agent AI (src/actions/agents.ts, chỉ ADMIN) hoặc scripts/agent-token.ts. Xác thực: src/lib/agent/token.ts.

export const AGENT_TOKEN_PREFIX = "qmsa_";
/** 32 byte ngẫu nhiên → 43 ký tự base64url; cộng tiền tố = 48 ký tự. */
const TOKEN_BODY_BYTES = 32;
/** Số ký tự đầu lưu kèm để người quản trị nhận ra token nào (không đủ để đoán token). */
const DISPLAY_PREFIX_LENGTH = 10;

export function generateAgentToken(): { token: string; tokenHash: string; prefix: string } {
  const token = AGENT_TOKEN_PREFIX + randomBytes(TOKEN_BODY_BYTES).toString("base64url");
  return { token, tokenHash: hashAgentToken(token), prefix: token.slice(0, DISPLAY_PREFIX_LENGTH) };
}

export function hashAgentToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Token từ header `Authorization: Bearer <token>`; sai khuôn → null (không tra DB với chuỗi lạ). */
export function bearerToken(header: string | null | undefined): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec(header?.trim() ?? "");
  const token = m?.[1];
  if (!token || !token.startsWith(AGENT_TOKEN_PREFIX) || token.length < 40 || token.length > 100) return null;
  return token;
}
