import { mobileRoute, readJson } from "@/lib/mobile/api";
import { changeMobilePassword } from "@/lib/mobile/profile";

// POST /api/mobile/v1/me/password — đổi mật khẩu { currentPassword, newPassword } → { ok: true }.
export const dynamic = "force-dynamic";

export const POST = mobileRoute(async ({ request }) => changeMobilePassword(await readJson(request)));
