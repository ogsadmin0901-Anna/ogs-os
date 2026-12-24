import "server-only";
import { db } from "@/lib/db";
import { requireSystemCeo } from "@/lib/data-hub/data-hub-access";
import { systemSpaceRows, type SystemSpaceRow } from "@/lib/spaces/space-config-model";

// OGS-238: dữ liệu tab Hệ thống → Không gian. Server-only. OGS-257: chỉ CEO V6.3 — loader tự kiểm requireSystemCeo
// (Admin hệ thống không còn mở được). Thao tác sửa space dùng chung với Cài đặt trong space giữ quyền cũ (@/lib/authz).

/** Mọi space trong dữ liệu (tên, mã, loại, số thành viên) → dòng bảng đã xếp (systemSpaceRows). */
export async function loadSystemSpaces(): Promise<SystemSpaceRow[]> {
  await requireSystemCeo();
  const spaces = await db.space.findMany({
    select: { id: true, name: true, key: true, type: true, _count: { select: { members: true } } },
    orderBy: { name: "asc" },
  });
  return systemSpaceRows(spaces.map((s) => ({ id: s.id, name: s.name, key: s.key, type: s.type, memberCount: s._count.members })));
}
