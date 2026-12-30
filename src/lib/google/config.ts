import "server-only";

// Cấu hình Google OAuth (Google Cloud → OAuth client "Web application") — hướng dẫn: docs/google-meet/SETUP.md.
// Thiếu GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / NEXTAUTH_URL → tính năng Google Meet ẩn khỏi UI (không lỗi).

/**
 * Chỉ xin quyền sự kiện lịch (tạo / sửa / xoá sự kiện có Meet) + email để biết tài khoản nào — không đọc Gmail / Drive.
 * OGS-372: thêm calendar.app.created — tạo lịch phụ "OGS Meeting" và chỉ đọc / sửa lịch do Ogs OS tạo (không đọc danh sách lịch cá nhân).
 * Anna bật quyền này ở màn đồng ý OAuth trên Google Cloud trước khi phát hành (docs/google-meet/MEETING-SYNC.md).
 */
export const GOOGLE_SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.app.created",
] as const;
export const CALENDAR_EVENTS_SCOPE = GOOGLE_SCOPES[2];
export const APP_CALENDAR_SCOPE = GOOGLE_SCOPES[3];

export const GOOGLE_CALLBACK_PATH = "/api/google/callback";

export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  /** Gốc QMS (NEXTAUTH_URL, không "/" cuối) — dựng redirect_uri và link quay lại (sau nginx, req.url là host nội bộ). */
  baseUrl: string;
  redirectUri: string;
}

export function googleConfig(): GoogleConfig | null {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const baseUrl = process.env.NEXTAUTH_URL?.trim().replace(/\/+$/, "");
  if (!clientId || !clientSecret || !baseUrl) return null;
  return { clientId, clientSecret, baseUrl, redirectUri: `${baseUrl}${GOOGLE_CALLBACK_PATH}` };
}
