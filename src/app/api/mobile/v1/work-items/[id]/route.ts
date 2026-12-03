import { mobileRoute, readJson } from "@/lib/mobile/api";
import { getMobileWorkItem, patchMobileWorkItem } from "@/lib/mobile/work-items";

// GET / PATCH /api/mobile/v1/work-items/<id> — chi tiết việc + sửa (whitelist 10 trường — lib/mobile/work-item-model.ts PATCHABLE_KEYS; description = chữ thường). Không xem được → 404, không có quyền sửa → 403.
export const dynamic = "force-dynamic";

export const GET = mobileRoute<{ id: string }>(async ({ session, params }) => getMobileWorkItem(session, params.id));

export const PATCH = mobileRoute<{ id: string }>(async ({ session, request, params }) =>
  patchMobileWorkItem(session, params.id, await readJson(request)),
);
