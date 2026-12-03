// Xử lý POST /api/ops/released (src/app/api/ops/released/route.ts) — tách khỏi DB để test được (release-route.test.ts): route chỉ truyền
// secret + 2 hàm DB. Thứ tự kiểm: token (401) → body (413 / 400) → repo có thật (400) → ghi phát hành (200 / 500).

import { createHash, timingSafeEqual } from "node:crypto";
import { parseReleaseBody, type ReleaseInput } from "./release-model";

const MAX_BODY_BYTES = 4 * 1024;

/** "Bearer <token>" → token; thiếu / sai dạng → null. */
export function bearerToken(header: string | null | undefined): string | null {
  const m = /^Bearer\s+(\S+)\s*$/i.exec(header ?? "");
  return m ? m[1] : null;
}

/** Secret ngắn hơn chừng này coi như chưa cấu hình (endpoint tắt). */
export const OPS_TOKEN_MIN_LENGTH = 24;

const sha256 = (text: string): Buffer => createHash("sha256").update(text, "utf8").digest();

/**
 * So token hằng thời gian: so SHA-256 của 2 bên (cùng 32 byte) bằng timingSafeEqual — không lộ nội dung lẫn độ dài token qua thời gian
 * phản hồi. Chưa cấu hình secret (rỗng / ngắn hơn OPS_TOKEN_MIN_LENGTH) → luôn sai.
 */
export function opsTokenMatches(expected: string | undefined, given: string | null): boolean {
  if (!expected || expected.length < OPS_TOKEN_MIN_LENGTH || !given) return false;
  return timingSafeEqual(sha256(expected), sha256(given));
}

export interface ReleaseRouteDeps<T> {
  /** process.env.OPS_RELEASE_TOKEN. */
  secret: string | undefined;
  repoExists: (repoKey: string) => Promise<boolean>;
  release: (input: ReleaseInput) => Promise<T>;
  now: () => Date;
}

export interface RouteReply {
  status: number;
  body: Record<string, unknown>;
}

export async function handleReleased<T extends object>(
  authorization: string | null,
  raw: string,
  deps: ReleaseRouteDeps<T>,
): Promise<RouteReply> {
  if (!opsTokenMatches(deps.secret, bearerToken(authorization))) return { status: 401, body: { error: "Sai hoặc thiếu token" } };
  if (raw.length > MAX_BODY_BYTES) return { status: 413, body: { error: "Body quá lớn" } };
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return { status: 400, body: { error: "JSON không hợp lệ" } };
  }
  const parsed = parseReleaseBody(body, deps.now());
  if (!parsed.ok) return { status: 400, body: { error: parsed.error } };
  if (!(await deps.repoExists(parsed.value.repo))) {
    return { status: 400, body: { error: `Không có repo "${parsed.value.repo}" trong danh sách repo agent` } };
  }
  try {
    return { status: 200, body: { ok: true, ...(await deps.release(parsed.value)) } };
  } catch (err) {
    console.error("[ops-released]", parsed.value.repo, err);
    return { status: 500, body: { error: "Không ghi được lần phát hành" } };
  }
}
