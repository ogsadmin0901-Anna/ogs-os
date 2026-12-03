import { mobileRoute, readJson } from "@/lib/mobile/api";
import { registerDevice, unregisterDevice } from "@/lib/mobile/chat";

// POST   /api/mobile/v1/devices { fcmToken, platform? } — lưu mã FCM của máy (nhận thông báo đẩy) sau khi đăng nhập / khi mã đổi.
// DELETE /api/mobile/v1/devices { fcmToken } — đăng xuất: xoá mã của máy.
export const dynamic = "force-dynamic";

export const POST = mobileRoute(async ({ session, request }) => registerDevice(session, await readJson(request)));

export const DELETE = mobileRoute(async ({ session, request }) => unregisterDevice(session, await readJson(request)));
