import type { PrismaClient } from "@prisma/client";
import { DEFAULT_ROLE_GRANTS, PERMISSIONS, type PermissionKey } from "@/lib/rbac/catalog";

// Nạp dữ liệu Company Hub lần đầu (OGS-34). Chạy lại an toàn — không xoá, không đè chỉnh sửa:
//  1. Quyền companyHub.view / manage / core.view. Quyền CHƯA có trong DB (lần đầu xuất hiện) → cấp cho các vai trò hệ thống đang có
//     theo DEFAULT_ROLE_GRANTS (Xem = mọi vai trò nội bộ; Quản lý + Cốt lõi = CEO). Quyền đã có → không cấp lại (admin gỡ ở /roles
//     thì lần khởi động sau không tự thêm lại). DB mới tinh: seedRbac cấp theo DEFAULT_ROLE_GRANTS như mọi quyền khác.
//     → prisma/seed.ts gọi seedCompanyHub TRƯỚC seedRbac (seedRbac tạo dòng quyền trước thì bước "lần đầu" sẽ bị bỏ qua).
//  2. 3 bài hướng dẫn trong gói onboarding — CHỈ khi bảng Training còn trống (người quản lý xoá / sửa sau đó thì không thêm lại).
// Không import db / "server-only": dùng được ở script lẫn server (ensureCompanyHubSeeded — hub-access.ts).

// OGS-252: + companyHub.delete (DB đang chạy cấp bằng prisma/sql/2026-12-24-ogs252-hub-delete-perm.sql — đã có thì bước này bỏ qua).
export const HUB_PERMISSIONS = ["companyHub.view", "companyHub.manage", "companyHub.core.view", "companyHub.delete"] as const satisfies readonly PermissionKey[];

/** Vai trò mặc định có từng quyền Hub (lấy từ DEFAULT_ROLE_GRANTS — 1 nguồn). Admin có qua bypass, không cần cấp. */
export function hubDefaultRoleKeys(perm: PermissionKey): string[] {
  return Object.entries(DEFAULT_ROLE_GRANTS)
    .filter(([, grants]) => grants.includes(perm))
    .map(([roleKey]) => roleKey);
}

async function seedHubRbac(db: PrismaClient): Promise<number> {
  let granted = 0;
  for (const key of HUB_PERMISSIONS) {
    const def = PERMISSIONS.find((p) => p.key === key)!;
    const existing = await db.permission.findUnique({ where: { key }, select: { id: true } });
    if (existing) continue;
    let permission: { id: string };
    try {
      permission = await db.permission.create({ data: { key: def.key, module: def.module, label: def.label }, select: { id: true } });
    } catch {
      // Tiến trình khác vừa tạo (chạy song song) → bên đó cấp quyền.
      continue;
    }
    const roles = await db.role.findMany({ where: { key: { in: hubDefaultRoleKeys(key) }, isSystem: true, isAdmin: false }, select: { id: true } });
    if (roles.length) {
      const res = await db.rolePermission.createMany({ data: roles.map((r) => ({ roleId: r.id, permissionId: permission.id })), skipDuplicates: true });
      granted += res.count;
    }
  }
  return granted;
}

/** 3 bài hướng dẫn có sẵn (AC7) — nội dung ngắn markdown, mở ngay trong OS. */
export const HUB_SEED_GUIDES: readonly { seedKey: string; topic: string; content: string }[] = [
  {
    seedKey: "guide-os-data-entry",
    topic: "Nhập liệu trên OS",
    content: [
      "# Nhập liệu trên Ogs OS",
      "Mọi việc, khách, deal, dự án đều nhập thẳng trên Ogs OS — không giữ bản riêng trên Sheet.",
      "## Các bước",
      "1. Bấm **+ Tạo nhanh** trên thanh trên cùng, chọn loại cần tạo (việc, khách, deal…).",
      "2. Điền các ô có dấu bắt buộc trước; ô nào chưa biết thì để trống, bổ sung sau.",
      "3. Chọn đúng người phụ trách (PIC) và hạn — Ogs OS nhắc việc qua Chuông theo hạn này.",
      "4. Bấm **Lưu**. Bản ghi mới có mã riêng (TASK-…, CUS…, DEAL-…, PRJ…) để tìm lại.",
      "## Lưu ý",
      "- Tài liệu (báo giá, hợp đồng…) để trên Drive, chỉ dán link vào Ogs OS.",
      "- Sửa nhầm thì sửa lại ngay trên bản ghi — lịch sử thay đổi được lưu tự động.",
    ].join("\n"),
  },
  {
    seedKey: "guide-find-legacy-code",
    topic: "Tìm Mã cũ",
    content: [
      "# Tìm theo Mã cũ",
      "Khách chuyển từ hệ thống cũ giữ **Mã cũ** (vd KH000123) bên cạnh mã mới CUS….",
      "## Cách tìm",
      "1. Gõ Mã cũ vào ô **Tìm kiếm** trên thanh trên cùng (từ 2 ký tự).",
      "2. Gõ đủ mã thì dòng khớp đúng mã đứng đầu danh sách, có nhãn \"Mã cũ\".",
      "3. Bấm dòng kết quả để mở hồ sơ khách.",
      "## Không thấy kết quả?",
      "- Kiểm tra bạn có thuộc space CRM của khách đó không — ô tìm chỉ trả dữ liệu bạn được xem.",
      "- Thử gõ tên khách thay cho mã.",
    ].join("\n"),
  },
  {
    seedKey: "guide-pick-category",
    topic: "Chọn danh mục",
    content: [
      "# Chọn danh mục khi nhập liệu",
      "Danh mục (Service Category, Ngành, Nguồn lead, Kênh…) giúp báo cáo gom số đúng nhóm.",
      "## Nguyên tắc",
      "1. Luôn chọn trong danh sách có sẵn — không gõ tên mới vào ô ghi chú để thay danh mục.",
      "2. Không thấy lựa chọn phù hợp: chọn gần đúng nhất và báo người quản lý danh mục để thêm.",
      "3. Danh mục \"Ngừng dùng\" không còn trong ô chọn; bản ghi cũ vẫn giữ giá trị cũ.",
      "## Ai quản lý danh mục?",
      "- Danh mục CRM: người có quyền quản lý pipeline của space CRM (Cài đặt CRM).",
      "- Danh mục Nhân sự: HR (Nhân sự → Danh mục).",
    ].join("\n"),
  },
];

async function seedGuides(db: PrismaClient): Promise<number> {
  if ((await db.hubTraining.count()) > 0) return 0;
  const res = await db.hubTraining.createMany({
    data: HUB_SEED_GUIDES.map((g, i) => ({
      seedKey: g.seedKey,
      topic: g.topic,
      kind: "DOC",
      // OGS-207: bài hướng dẫn có sẵn thuộc nhóm "Hướng dẫn OS" (chỉ khi seed mới; bài đã seed trước đó giữ nhóm trống theo spec).
      groupKey: "os_guide",
      content: g.content,
      inOnboarding: true,
      onboardingOrder: i + 1,
      sharingLevel: "INTERNAL" as const,
    })),
    skipDuplicates: true,
  });
  return res.count;
}

export async function seedCompanyHub(db: PrismaClient): Promise<{ grants: number; guides: number }> {
  const grants = await seedHubRbac(db);
  const guides = await seedGuides(db);
  return { grants, guides };
}
