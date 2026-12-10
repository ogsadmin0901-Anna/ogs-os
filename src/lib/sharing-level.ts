// Mức chia sẻ dùng chung (OGS-34 — Company Hub; US mức chia sẻ 06.2–06.4 dùng lại). THUẦN — test: sharing-level.test.ts.
//  - CORE_INTERNAL (Nội bộ cốt lõi): chỉ người có quyền "xem Nội bộ cốt lõi" (Company Hub: companyHub.core.view) thấy / tạo / sửa.
//  - INTERNAL (Nội bộ — mặc định): mọi người trong OGS có quyền xem khu vực đó.
//  - SHAREABLE (Có thể chia sẻ): như Nội bộ, chỉ là nhãn "được phép gửi link ra ngoài" — KHÔNG có trang công khai.
// Đổi tên mã / cách hiểu thì chỉ sửa ở đây (enum SharingLevel trong prisma/schema.prisma giữ cùng tên mã).

export const SHARING_LEVELS = ["CORE_INTERNAL", "INTERNAL", "SHAREABLE"] as const;
export type SharingLevelCode = (typeof SHARING_LEVELS)[number];

export const DEFAULT_SHARING_LEVEL: SharingLevelCode = "INTERNAL";

/** Người xem, chỉ phần cần cho luật mức chia sẻ. */
export interface SharingViewer {
  /** Có quyền xem bản ghi Nội bộ cốt lõi. */
  canViewCore: boolean;
}

export function isSharingLevel(value: unknown): value is SharingLevelCode {
  return typeof value === "string" && (SHARING_LEVELS as readonly string[]).includes(value);
}

/** Người xem có được thấy (tên, link, mọi trường) bản ghi ở mức này không. Mức lạ → không. */
export function canSeeSharingLevel(user: SharingViewer, level: unknown): boolean {
  if (!isSharingLevel(level)) return false;
  return level === "CORE_INTERNAL" ? user.canViewCore : true;
}

/** Các mức người xem được thấy — dùng cho điều kiện lọc ở DB (`sharingLevel: { in: … }`). */
export function visibleSharingLevels(user: SharingViewer): SharingLevelCode[] {
  return SHARING_LEVELS.filter((l) => canSeeSharingLevel(user, l));
}

/** Người xem được đặt / chọn mức này cho bản ghi không (không có quyền cốt lõi thì không chọn được "Nội bộ cốt lõi"). */
export function canAssignSharingLevel(user: SharingViewer, level: unknown): boolean {
  return canSeeSharingLevel(user, level);
}

/** Điều kiện Prisma: chỉ bản ghi người xem được thấy. Gộp vào `where` của MỌI truy vấn trả dữ liệu. */
export function sharingLevelWhere(user: SharingViewer): { sharingLevel: { in: SharingLevelCode[] } } {
  return { sharingLevel: { in: visibleSharingLevels(user) } };
}
