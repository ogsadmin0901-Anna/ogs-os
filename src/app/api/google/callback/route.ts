import type { NextRequest } from "next/server";
import { getActiveRouteSession } from "@/lib/require-auth";
import { saveGoogleAccount } from "@/lib/google/account";
import { CALENDAR_EVENTS_SCOPE, googleConfig } from "@/lib/google/config";
import { connectResultPage, GOOGLE_NONCE_COOKIE, type GoogleConnectResult } from "@/lib/google/connect-page";
import { idTokenEmail } from "@/lib/google/id-token";
import { exchangeCode } from "@/lib/google/oauth";
import { scheduleReconcile } from "@/lib/google/os-push";
import { recordCalendarGrant } from "@/lib/google/meeting-gsync-core";
import { scheduleMeetingSync } from "@/lib/google/meeting-gsync";
import { verifyState } from "@/lib/google/secrets";
import { CALENDAR_HREF } from "@/lib/app-shell/app-nav-model";

// Google chuyển về đây sau khi người dùng đồng ý (redirect_uri đăng ký trong Google Cloud — docs/google-meet/SETUP.md).
// Kiểm: chữ ký + hạn của `state`, nonce khớp cookie, người đang đăng nhập = người bắt đầu kết nối, đã cấp quyền sự kiện lịch.
// Đổi code → token, lưu MÃ HOÁ (google_account). Trả trang nhỏ: popup báo form rồi tự đóng / cả trang quay về Calendar.

// OGS-294: không có đường quay về (state hỏng / hết hạn) → tab "Lịch" của trang Công việc (/calendar). Bấm Kết nối từ tab Lịch thì
// returnTo là chính URL đang mở (giữ ?view=week / ?date) — cũng là tab Lịch.
const DEFAULT_RETURN = CALENDAR_HREF;

function page(result: GoogleConnectResult, origin: string, returnTo: string): Response {
  const res = new Response(connectResultPage(result, origin, returnTo), {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
  res.headers.append("Set-Cookie", `${GOOGLE_NONCE_COOKIE}=; Path=/api/google; Max-Age=0; HttpOnly; SameSite=Lax`);
  return res;
}

export async function GET(req: NextRequest) {
  const config = googleConfig();
  if (!config) return new Response("Google chưa được cấu hình trên máy chủ này", { status: 503 });
  const origin = config.baseUrl;
  const params = req.nextUrl.searchParams;
  const state = verifyState(params.get("state") ?? "");
  const returnTo = state?.returnTo ?? DEFAULT_RETURN;
  const fail = (error: string) => page({ ok: false, error }, origin, returnTo);

  if (!state || state.nonce !== req.cookies.get(GOOGLE_NONCE_COOKIE)?.value) {
    return fail("Phiên kết nối đã hết hạn — bấm “Kết nối Google” lại");
  }
  const session = await getActiveRouteSession();
  if (!session || session.user.id !== state.userId) return fail("Phiên đăng nhập QMS đã đổi — đăng nhập lại rồi thử lại");
  if (params.get("error")) return fail(params.get("error") === "access_denied" ? "Bạn đã huỷ kết nối" : "Google từ chối yêu cầu");
  const code = params.get("code");
  if (!code) return fail("Thiếu mã xác nhận từ Google");

  try {
    const tokens = await exchangeCode(config, code);
    if (!tokens.scope.split(" ").includes(CALENDAR_EVENTS_SCOPE)) {
      return fail("Cần tick cho phép “Xem và sửa sự kiện trên lịch” để tạo Google Meet");
    }
    const email = idTokenEmail(tokens.idToken);
    if (!email) return fail("Không đọc được email tài khoản Google");
    await saveGoogleAccount(session.user.id, email, tokens);
    // OGS-372: ghi quyền lịch "OGS Meeting" (calendar.app.created — thiếu thì nhắc kết nối lại, các tính năng cũ vẫn chạy).
    await recordCalendarGrant(session.user.id, email, tokens.scope);
    // OGS-217: vừa kết nối → đẩy việc chưa xong có hạn từ hôm nay + ca Live sắp tới của chính người này (chạy nền, không trùng).
    scheduleReconcile(session.user.id, { force: true });
    // OGS-372: tạo lịch "OGS Meeting", đẩy cuộc họp đang chờ, đọc lịch lần đầu.
    scheduleMeetingSync(session.user.id, { force: true });
    return page({ ok: true, email }, origin, returnTo);
  } catch (err) {
    console.error("[google] kết nối Google thất bại", err);
    return fail("Lỗi khi lưu kết nối, vui lòng thử lại");
  }
}
