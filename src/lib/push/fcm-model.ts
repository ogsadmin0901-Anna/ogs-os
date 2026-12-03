import { createSign } from "node:crypto";

// Firebase Cloud Messaging (HTTP v1) — phần THUẦN: đọc khoá service account, ký JWT xin access token, dựng tin, phân loại lỗi.
// Test: fcm-model.test.ts. Phần gọi mạng: fcm.ts. Gọi thẳng REST của Google (không dùng firebase-admin) — repo đang tự gọi REST
// Google ở src/lib/google; tránh kéo cả bộ thư viện Firebase Admin chỉ để gửi 1 loại tin.

export const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const ASSERTION_TTL_SECONDS = 3600;

export interface ServiceAccount {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

/** JSON khoá service account (tải ở Firebase Console → Project settings → Service accounts) → các trường cần; sai dạng → null. */
export function parseServiceAccount(raw: string | null | undefined): ServiceAccount | null {
  if (!raw?.trim()) return null;
  try {
    const json = JSON.parse(raw) as { project_id?: unknown; client_email?: unknown; private_key?: unknown };
    const { project_id: projectId, client_email: clientEmail, private_key: privateKey } = json;
    if (typeof projectId !== "string" || typeof clientEmail !== "string" || typeof privateKey !== "string") return null;
    if (!projectId || !clientEmail || !privateKey.includes("PRIVATE KEY")) return null;
    // Biến môi trường 1 dòng hay giữ "\n" dạng chữ.
    return { projectId, clientEmail, privateKey: privateKey.replace(/\\n/g, "\n") };
  } catch {
    return null;
  }
}

const b64url = (value: string | Buffer) => Buffer.from(value).toString("base64url");

/** JWT (RS256) đổi lấy access token OAuth của Google (grant jwt-bearer). `nowSeconds` = giây Unix. */
export function buildJwtAssertion(account: ServiceAccount, nowSeconds: number): string {
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(
    JSON.stringify({
      iss: account.clientEmail,
      scope: FCM_SCOPE,
      aud: GOOGLE_TOKEN_URL,
      iat: nowSeconds,
      exp: nowSeconds + ASSERTION_TTL_SECONDS,
    }),
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  return `${header}.${claims}.${signer.sign(account.privateKey).toString("base64url")}`;
}

export const fcmSendUrl = (projectId: string) =>
  `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/messages:send`;

export interface PushContent {
  title: string;
  body: string;
  /** Thông báo cùng tag thay nhau trên khay (1 dòng / hội thoại). */
  tag: string;
  /** Giá trị phải là chuỗi (luật FCM). */
  data: Record<string, string>;
  /** Ảnh kèm thông báo (avatar người gửi) — link https công khai, ảnh thường (không SVG). */
  image?: string;
}

/** Thân request `messages:send` cho 1 máy (Android + iPhone — FCM chuyển tiếp sang APNs). */
export function buildFcmMessage(fcmToken: string, push: PushContent) {
  return {
    message: {
      token: fcmToken,
      // Android: FCM tự tải `image` và hiện kèm thông báo.
      notification: { title: push.title, body: push.body, ...(push.image ? { image: push.image } : {}) },
      data: push.data,
      android: {
        priority: "HIGH",
        notification: { tag: push.tag, sound: "default", default_vibrate_timings: true },
      },
      apns: {
        payload: {
          aps: {
            // Không khai `sound` thì APNs hiện thông báo im lặng → dùng âm báo mặc định của máy.
            sound: "default",
            // iPhone không tự tải ảnh: mutable-content cho Notification Service Extension của app chạy trước khi
            // hiện thông báo, đọc link ở `fcm_options.image`, tải + gắn ảnh (arena-os-app/targets/notification-service).
            ...(push.image ? { "mutable-content": 1 } : {}),
          },
        },
        ...(push.image ? { fcm_options: { image: push.image } } : {}),
      },
    },
  };
}

export type FcmFailure = "invalid_token" | "retry" | "error";

/**
 * Lỗi của `messages:send` → mã hỏng (xoá thiết bị) / thử lại được / lỗi khác. Mã hỏng: UNREGISTERED (gỡ app, mã hết hạn),
 * SENDER_ID_MISMATCH (mã của dự án Firebase khác), INVALID_ARGUMENT nói về registration token.
 */
export function classifyFcmError(status: number, body: unknown): FcmFailure {
  const error = (body as { error?: { status?: string; message?: string; details?: { errorCode?: string }[] } } | null)?.error;
  const codes = new Set([error?.status, ...(error?.details ?? []).map((d) => d?.errorCode)].filter(Boolean));
  if (codes.has("UNREGISTERED") || codes.has("SENDER_ID_MISMATCH")) return "invalid_token";
  if (status === 404 && codes.has("NOT_FOUND")) return "invalid_token";
  if (codes.has("INVALID_ARGUMENT") && /registration token/i.test(error?.message ?? "")) return "invalid_token";
  if (status === 429 || status >= 500 || codes.has("UNAVAILABLE") || codes.has("INTERNAL") || codes.has("QUOTA_EXCEEDED")) return "retry";
  return "error";
}
