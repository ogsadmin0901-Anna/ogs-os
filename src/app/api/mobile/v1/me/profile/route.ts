import { mobileRoute, readJson } from "@/lib/mobile/api";
import { getMobileProfile, patchMobileProfile } from "@/lib/mobile/profile";

// GET / PATCH /api/mobile/v1/me/profile — xem / sửa hồ sơ của mình (họ tên, chức danh, SĐT, email liên hệ). Sai dữ liệu → 400 { error, code: "invalid", fields }.
export const dynamic = "force-dynamic";

export const GET = mobileRoute(async () => getMobileProfile());
export const PATCH = mobileRoute(async ({ request }) => patchMobileProfile(await readJson(request)));
