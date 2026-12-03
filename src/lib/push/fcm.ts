import "server-only";
import { readFileSync } from "node:fs";
import {
  GOOGLE_TOKEN_URL,
  buildFcmMessage,
  buildJwtAssertion,
  classifyFcmError,
  fcmSendUrl,
  parseServiceAccount,
  type FcmFailure,
  type PushContent,
  type ServiceAccount,
} from "@/lib/push/fcm-model";

// Gửi thông báo đẩy qua Firebase Cloud Messaging HTTP v1 (EXC-1436). Khoá service account lấy từ môi trường (KHÔNG ghi vào code):
//   FIREBASE_SERVICE_ACCOUNT_JSON = nội dung JSON khoá (1 dòng), hoặc
//   FIREBASE_SERVICE_ACCOUNT_FILE / GOOGLE_APPLICATION_CREDENTIALS = đường dẫn file JSON khoá (để ngoài git).
// Thiếu / sai cấu hình → isPushConfigured() = false: bỏ qua gửi đẩy + ghi log 1 lần, chat vẫn chạy bình thường.

const FETCH_TIMEOUT_MS = 10_000;
/** Đổi access token trước khi hết hạn bấy nhiêu. */
const TOKEN_REFRESH_MARGIN_MS = 5 * 60_000;

interface FcmState {
  account: ServiceAccount | null | undefined;
  accessToken: { value: string; expiresAt: number } | null;
  pendingToken: Promise<string> | null;
  warned: boolean;
}

const g = globalThis as unknown as { __arenaFcm?: FcmState };
const state: FcmState = (g.__arenaFcm ??= { account: undefined, accessToken: null, pendingToken: null, warned: false });

function readAccountConfig(): string | null {
  const inline = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (inline) return inline;
  const file = process.env.FIREBASE_SERVICE_ACCOUNT_FILE?.trim() || process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim();
  if (!file) return null;
  try {
    return readFileSync(file, "utf8");
  } catch (err) {
    console.error("[push] không đọc được file khoá Firebase:", err instanceof Error ? err.message : err);
    return null;
  }
}

function account(): ServiceAccount | null {
  if (state.account === undefined) state.account = parseServiceAccount(readAccountConfig());
  return state.account;
}

/** Đã có khoá Firebase hợp lệ. Chưa có → ghi log 1 lần / tiến trình. */
export function isPushConfigured(): boolean {
  if (account()) return true;
  if (!state.warned) {
    state.warned = true;
    console.warn("[push] Chưa cấu hình Firebase (FIREBASE_SERVICE_ACCOUNT_JSON / FIREBASE_SERVICE_ACCOUNT_FILE) — bỏ qua thông báo đẩy.");
  }
  return false;
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
}

async function requestAccessToken(sa: ServiceAccount): Promise<string> {
  const res = await fetchWithTimeout(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: buildJwtAssertion(sa, Math.floor(Date.now() / 1000)),
    }),
  });
  const json = (await res.json().catch(() => null)) as { access_token?: string; expires_in?: number } | null;
  if (!res.ok || !json?.access_token) throw new Error(`[push] Google từ chối khoá Firebase (HTTP ${res.status})`);
  state.accessToken = { value: json.access_token, expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000 };
  return json.access_token;
}

async function accessToken(sa: ServiceAccount): Promise<string> {
  const cached = state.accessToken;
  if (cached && cached.expiresAt - TOKEN_REFRESH_MARGIN_MS > Date.now()) return cached.value;
  state.pendingToken ??= requestAccessToken(sa).finally(() => {
    state.pendingToken = null;
  });
  return state.pendingToken;
}

export type FcmResult = { ok: true } | { ok: false; reason: FcmFailure | "not_configured" };

/** Gửi 1 thông báo tới 1 máy. Không ném lỗi (lỗi mạng / Google → ok:false). */
export async function sendPush(fcmToken: string, push: PushContent): Promise<FcmResult> {
  const sa = account();
  if (!sa) return { ok: false, reason: "not_configured" };
  try {
    const send = async () =>
      fetchWithTimeout(fcmSendUrl(sa.projectId), {
        method: "POST",
        headers: { Authorization: `Bearer ${await accessToken(sa)}`, "Content-Type": "application/json" },
        body: JSON.stringify(buildFcmMessage(fcmToken, push)),
      });
    let res = await send();
    if (res.status === 401) {
      // Access token bị thu hồi sớm → xin lại 1 lần.
      state.accessToken = null;
      res = await send();
    }
    if (res.ok) return { ok: true };
    const reason = classifyFcmError(res.status, await res.json().catch(() => null));
    if (reason !== "invalid_token") console.error(`[push] FCM trả lỗi HTTP ${res.status} (${reason})`);
    return { ok: false, reason };
  } catch (err) {
    console.error("[push] gửi FCM lỗi:", err instanceof Error ? err.message : err);
    return { ok: false, reason: "retry" };
  }
}
