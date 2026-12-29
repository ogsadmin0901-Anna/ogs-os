/**
 * Loại space dùng được. DISCOVERY đã NGỪNG (docs/discovery-removal.md — bước 1): không tạo mới được,
 * space DISCOVERY cũ bị ẩn khỏi sidebar / danh sách space. Giá trị enum trong DB còn giữ tới bước 2.
 * Module thuần (không import db) — dùng được cả client lẫn server.
 */

export const CREATABLE_SPACE_TYPES = ["SCRUM", "CRM", "HR_FIN", "SIMPLE"] as const;

export type CreatableSpaceType = (typeof CREATABLE_SPACE_TYPES)[number];

/** Chặn tạo / đổi sang loại space đã ngừng (vd createSpace, updateSpace phía server). */
export function isCreatableSpaceType(type: unknown): type is CreatableSpaceType {
  return typeof type === "string" && (CREATABLE_SPACE_TYPES as readonly string[]).includes(type);
}

/** Mẫu "Đơn giản" (OGS-355): space chỉ có danh sách / bảng việc — không sprint, không phễu / khách, không luồng duyệt riêng. */
export const SIMPLE_SPACE_TYPE = "SIMPLE" as const;

export function isSimpleSpaceType(type: string | null | undefined): boolean {
  return type === SIMPLE_SPACE_TYPE;
}

/**
 * Cờ quay lui của mẫu Đơn giản (OGS-355): biến môi trường SPACE_TEMPLATE_SIMPLE — MẶC ĐỊNH BẬT; "0" / "false" / "off" / "no" → ẩn mẫu ở
 * /spaces/new và createSpace từ chối loại SIMPLE (dùng khi quay lui — prisma/sql/manual/2026-12-29-ogs355-rollback.sql).
 */
export const SIMPLE_TEMPLATE_ENV = "SPACE_TEMPLATE_SIMPLE";
const OFF_VALUES: ReadonlySet<string> = new Set(["0", "false", "off", "no"]);

export function isSimpleTemplateOn(env: Readonly<Record<string, string | undefined>>): boolean {
  const raw = env[SIMPLE_TEMPLATE_ENV];
  return raw === undefined || !OFF_VALUES.has(raw.trim().toLowerCase());
}

/** Loại space tạo được theo cờ (mẫu Đơn giản tắt → bỏ SIMPLE). */
export function creatableSpaceTypes(env: Readonly<Record<string, string | undefined>>): CreatableSpaceType[] {
  return CREATABLE_SPACE_TYPES.filter((t) => t !== SIMPLE_SPACE_TYPE || isSimpleTemplateOn(env));
}

/**
 * Space loại đã ngừng (DISCOVERY) — ẩn khỏi điều hướng. Nhận `string` (không phải enum Prisma) để vẫn
 * biên dịch được khi bước 2 xoá giá trị DISCOVERY khỏi enum SpaceType.
 */
export function isRetiredSpaceType(type: string): boolean {
  return type === "DISCOVERY";
}

/** Space không hiện trong sidebar / danh sách space / chọn space của Plans: DISCOVERY đã ngừng. */
export function isHiddenSpaceType(type: string): boolean {
  return isRetiredSpaceType(type);
}

/**
 * Loại space có mục Dự án (tab Dự án, Workload, chỉ tiêu, Nhập dự án, bàn giao deal). OGS-131: thêm CRM — dự án khách + task của
 * staff nằm ở space Clients (CRM); space SCRUM (OGS AI OS) chỉ còn việc xây OS.
 */
export const PROJECT_SPACE_TYPES = ["SCRUM", "CRM"] as const;

export function hasProjectsSpaceType(type: string | null | undefined): boolean {
  return !!type && (PROJECT_SPACE_TYPES as readonly string[]).includes(type);
}

/** Trang mở khi bấm vào space: Backlog của space. */
export function spaceHomeHref(spaceId: string): string {
  return `/spaces/${spaceId}`;
}
